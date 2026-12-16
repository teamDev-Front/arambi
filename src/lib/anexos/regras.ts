// Regras dos anexos de lançamentos (migration 0075) — usadas na tela E no servidor.
// O servidor confere tudo de novo: a tela só evita uma ida e volta inútil.

export type OrigemAnexo = "empresa" | "dl";
export type TipoAnexo = "nf" | "boleto" | "comprovante" | "outro";

export const TIPOS_ANEXO: { value: TipoAnexo; label: string }[] = [
  { value: "nf", label: "Nota fiscal" },
  { value: "boleto", label: "Boleto" },
  { value: "comprovante", label: "Comprovante" },
  { value: "outro", label: "Outro" },
];

export function rotuloTipoAnexo(tipo: string): string {
  return TIPOS_ANEXO.find((t) => t.value === tipo)?.label ?? "Outro";
}

export const ANEXO_MAX_BYTES = 10 * 1024 * 1024;
export const ANEXO_MAX_NOME = 200;
/** Por lançamento — evita que um envio em loop encha o bucket. */
export const ANEXO_MAX_POR_LANCAMENTO = 20;

/** mime → extensão gravada no B2. */
export const EXT_POR_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/xml": "xml",
  "text/xml": "xml",
};

export const ACCEPT_ANEXO = ".pdf,.jpg,.jpeg,.png,.webp,.xml,application/pdf,image/jpeg,image/png,image/webp,application/xml,text/xml";

/**
 * Mime do arquivo escolhido. O navegador às vezes manda vazio (XML no Windows)
 * ou "application/octet-stream": nesse caso decide pela extensão.
 */
export function mimeDoArquivo(nome: string, mimeNavegador: string): string | null {
  if (mimeNavegador && EXT_POR_MIME[mimeNavegador]) return mimeNavegador;
  const ext = nome.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  const porExt: Record<string, string> = {
    pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
    webp: "image/webp", xml: "application/xml",
  };
  return porExt[ext] ?? null;
}

/**
 * Tipo REAL pelos primeiros bytes (assinatura do arquivo). Devolve o mime
 * detectado ou null. XML aceita BOM e espaços antes do "<".
 */
export function detectarMimeReal(bytes: Uint8Array): string | null {
  const b = bytes;
  const comeca = (...sig: number[]) => sig.every((v, i) => b[i] === v);
  if (comeca(0x25, 0x50, 0x44, 0x46)) return "application/pdf";             // %PDF
  if (comeca(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (comeca(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (comeca(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    return "image/webp";                                                     // RIFF....WEBP
  }
  let i = 0;
  if (comeca(0xef, 0xbb, 0xbf)) i = 3;                                       // BOM UTF-8
  while (i < b.length && (b[i] === 0x20 || b[i] === 0x09 || b[i] === 0x0a || b[i] === 0x0d)) i++;
  if (b[i] === 0x3c) return "application/xml";                               // "<"
  return null;
}

/** O mime declarado bate com o detectado? (XML: application/xml ≡ text/xml). */
export function mimeConfere(declarado: string, detectado: string | null): boolean {
  if (!detectado) return false;
  const norm = (m: string) => (m === "text/xml" ? "application/xml" : m);
  return norm(declarado) === norm(detectado);
}

/** Tira caracteres de controle e espaços repetidos do nome exibido. */
export function limparNomeArquivo(nome: string): string {
  return Array.from(nome)
    .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c))
    .join("")
    .replace(/[\\/]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, ANEXO_MAX_NOME)
    .replace(/[\uD800-\uDBFF]$/, ""); // o corte não pode deixar meio emoji no fim
}

/**
 * Cabeçalho Content-Disposition com o nome do arquivo (abrir ou baixar).
 * O B2 valida a gramática ao pé da letra (RFC 8187) e recusa o link inteiro se
 * sobrar ( ) ' ou * em filename* — e encodeURIComponent NÃO codifica esses
 * quatro. "boleto (1).pdf" não abria (16-dez-2026).
 */
export function cabecalhoDisposicao(nome: string, inline: boolean): string {
  const ascii = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "'");
  const utf8 = encodeURIComponent(nome)
    .replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

/** "Boleto Copasul (v2).pdf" → "boleto-copasul-v2" (vai na chave do B2). */
export function slugNomeArquivo(nome: string): string {
  const slug = nome
    .replace(/\.[^.]*$/, "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return slug || "arquivo";
}

export function formatarTamanho(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}
