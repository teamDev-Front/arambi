// Armazenamento de todos os arquivos do sistema no Backblaze B2 (API compatível
// com S3): anexos dos lançamentos, PDFs de Documentos e anexos dos Assistentes
// (os dois últimos passam por arquivos.ts, que também acha os antigos).
// SÓ NO SERVIDOR: usa as chaves do B2.
//
// Variáveis de ambiente (Vercel → Settings → Environment Variables):
//   B2_S3_ENDPOINT      https://s3.<região>.backblazeb2.com  (aparece no bucket, campo "Endpoint")
//   B2_BUCKET           nome do bucket (privado)
//   B2_KEY_ID           keyID da Application Key (restrita ao bucket)
//   B2_APPLICATION_KEY  applicationKey (aparece uma vez só, ao criar a chave)
//   B2_REGION           opcional — sai do endpoint (ex.: us-east-005)
// Sem as quatro primeiras, configB2() devolve null e as rotas respondem 503
// "armazenamento ainda não configurado" (nada finge que deu certo).
//
// Pegadinhas conferidas na documentação (dez/2026):
//   • SDK v3 manda checksum CRC32 por padrão e põe x-amz-checksum-* no link
//     assinado — o envio pelo navegador quebra. Por isso WHEN_REQUIRED.
//   • B2 é sempre versionado: DeleteObject sem VersionId só ESCONDE o arquivo
//     (continua ocupando e sendo cobrado). Aqui apaga versão por versão.
//   • O link assinado não limita o tamanho: o servidor confere depois (HEAD).
//   • O link de envio continuaria valendo depois da conferência e permitiria
//     trocar o arquivo. Por isso o navegador envia para uploads/… e, conferido,
//     o servidor COPIA para anexos/… (chave que o navegador nunca recebe) e
//     apaga o de uploads/ (revisão de 13-dez).

import "server-only";
import {
  S3Client,
  CopyObjectCommand,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { cabecalhoDisposicao } from "@/lib/anexos/regras";

export interface ConfigB2 {
  endpoint: string;
  region: string;
  bucket: string;
  keyId: string;
  appKey: string;
}

export function configB2(): ConfigB2 | null {
  const endpoint = process.env.B2_S3_ENDPOINT?.trim().replace(/\/+$/, "");
  const bucket = process.env.B2_BUCKET?.trim();
  const keyId = process.env.B2_KEY_ID?.trim();
  const appKey = process.env.B2_APPLICATION_KEY?.trim();
  if (!endpoint || !bucket || !keyId || !appKey) return null;
  const comHttps = /^https?:\/\//i.test(endpoint) ? endpoint : `https://${endpoint}`;
  const region = process.env.B2_REGION?.trim()
    || comHttps.match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/i)?.[1]
    || "us-east-005";
  return { endpoint: comHttps, region, bucket, keyId, appKey };
}

let cache: { chave: string; cliente: S3Client } | null = null;

function cliente(cfg: ConfigB2): S3Client {
  const chave = `${cfg.endpoint}|${cfg.region}|${cfg.keyId}`;
  if (cache?.chave === chave) return cache.cliente;
  const c = new S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    credentials: { accessKeyId: cfg.keyId, secretAccessKey: cfg.appKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  cache = { chave, cliente: c };
  return c;
}

/** Link assinado para o navegador enviar o arquivo (PUT, 5 min). */
export async function urlDeEnvio(cfg: ConfigB2, key: string, mime: string): Promise<string> {
  return getSignedUrl(
    cliente(cfg),
    new PutObjectCommand({ Bucket: cfg.bucket, Key: key, ContentType: mime }),
    { expiresIn: 300, signableHeaders: new Set(["content-type"]) },
  );
}

/** Grava um arquivo gerado pelo próprio servidor (ex.: PDF de Documentos). */
export async function enviarArquivo(cfg: ConfigB2, key: string, bytes: Uint8Array, mime: string): Promise<void> {
  await cliente(cfg).send(new PutObjectCommand({
    Bucket: cfg.bucket, Key: key, Body: bytes, ContentType: mime, ContentLength: bytes.length,
  }));
}

/** Copia o arquivo conferido para a chave final (servidor → servidor). */
export async function copiarArquivo(cfg: ConfigB2, de: string, para: string, mime: string): Promise<void> {
  await cliente(cfg).send(new CopyObjectCommand({
    Bucket: cfg.bucket,
    Key: para,
    CopySource: `${cfg.bucket}/${de.split("/").map(encodeURIComponent).join("/")}`,
    ContentType: mime,
    MetadataDirective: "REPLACE",
  }));
}

/** Link assinado de leitura (5 min). inline = abre no navegador; senão baixa. */
export async function urlDeLeitura(
  cfg: ConfigB2,
  key: string,
  nomeArquivo: string,
  mime: string,
  inline = true,
): Promise<string> {
  return getSignedUrl(
    cliente(cfg),
    new GetObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
      ResponseContentDisposition: cabecalhoDisposicao(nomeArquivo, inline),
      ResponseContentType: mime,
    }),
    { expiresIn: 300 },
  );
}

export interface ArquivoNoB2 {
  tamanho: number;
  inicio: Uint8Array; // primeiros bytes (assinatura do tipo)
}

/** Tamanho do arquivo em bytes. null = não existe no B2. */
export async function tamanhoNoB2(cfg: ConfigB2, key: string): Promise<number | null> {
  try {
    const head = await cliente(cfg).send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }));
    return Number(head.ContentLength ?? 0);
  } catch (e) {
    const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return null;
    throw e;
  }
}

/** Conteúdo inteiro do arquivo. Confira o tamanho antes (tamanhoNoB2). */
export async function baixarArquivo(cfg: ConfigB2, key: string): Promise<Uint8Array> {
  const obj = await cliente(cfg).send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }));
  return obj.Body ? await obj.Body.transformToByteArray() : new Uint8Array();
}

/** Arquivos de uma pasta: chave → tamanho. */
export async function listarPasta(cfg: ConfigB2, prefixo: string): Promise<Map<string, number>> {
  const arquivos = new Map<string, number>();
  let token: string | undefined;
  do {
    const r = await cliente(cfg).send(new ListObjectsV2Command({
      Bucket: cfg.bucket, Prefix: prefixo, ContinuationToken: token,
    }));
    for (const o of r.Contents ?? []) if (o.Key) arquivos.set(o.Key, Number(o.Size ?? 0));
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
  return arquivos;
}

/** Confere o arquivo enviado: tamanho real + primeiros 16 bytes. null = não existe. */
export async function conferirArquivo(cfg: ConfigB2, key: string): Promise<ArquivoNoB2 | null> {
  const tamanho = await tamanhoNoB2(cfg, key);
  if (tamanho === null) return null;
  if (tamanho <= 0) return { tamanho, inicio: new Uint8Array() };
  const obj = await cliente(cfg).send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key, Range: "bytes=0-15" }));
  const inicio = obj.Body ? await obj.Body.transformToByteArray() : new Uint8Array();
  return { tamanho, inicio };
}

/**
 * Apaga o arquivo de vez (todas as versões e marcadores). Se a chave do B2 não
 * puder listar versões, cai para o DeleteObject simples (esconde) e avisa no log.
 */
export async function apagarArquivo(cfg: ConfigB2, key: string): Promise<void> {
  const c = cliente(cfg);
  let versoes: { VersionId?: string }[] = [];
  try {
    const r = await c.send(new ListObjectVersionsCommand({ Bucket: cfg.bucket, Prefix: key }));
    versoes = [...(r.Versions ?? []), ...(r.DeleteMarkers ?? [])]
      .filter((v) => (v as { Key?: string }).Key === key);
  } catch (e) {
    console.warn(`[anexos] sem permissão para listar versões no B2 (${(e as Error).message}); o arquivo será só ocultado.`);
    await c.send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key }));
    return;
  }
  if (versoes.length === 0) return;
  for (const v of versoes) {
    await c.send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key, VersionId: v.VersionId }));
  }
}
