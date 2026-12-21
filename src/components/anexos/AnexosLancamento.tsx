"use client";
// Seção "Documentos" do formulário do lançamento (Financeiro e DL) — anexos de
// NF, boleto, comprovante (migration 0075, pedido da Ana). O arquivo vai direto
// para o Backblaze B2; nada aparece como enviado antes de o servidor confirmar.
// Desde 21-dez (Adri, 0078) um arquivo pode ter vários tipos: ela junta NF +
// boleto + termo de transferência no mesmo PDF.
//
// Lançamento já salvo: envia na hora. Lançamento novo: os arquivos ficam na fila
// ("pendentes") e a tela os envia logo depois de salvar.

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Image as ImageIcon, FileCode2, Paperclip, Trash2, Download, Eye, Loader2, Upload, UploadCloud, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { formatDate } from "@/lib/utils/format";
import {
  enviarAnexo, excluirAnexo, listarAnexos, suportaAnexos, trocarTiposAnexo, urlAnexo,
} from "@/lib/queries/anexos";
import {
  ACCEPT_ANEXO, ANEXO_MAX_BYTES, formatarTamanho, mimeDoArquivo, rotuloTipos, tiposDoAnexo,
  type OrigemAnexo, type TipoAnexo,
} from "@/lib/anexos/regras";
import { EtiquetasTipos, SeletorTipos } from "@/components/anexos/TiposAnexo";
import type { AnexoRow } from "@/types";

export interface AnexoPendente {
  arquivo: File;
  tipos: TipoAnexo[];
}

interface Props {
  origem: OrigemAnexo;
  /** null = lançamento ainda não salvo (usa a fila de pendentes). */
  lancamentoId: string | null;
  podeEditar: boolean;
  pendentes?: AnexoPendente[];
  onPendentesChange?: (p: AnexoPendente[]) => void;
  /** Avisa a tela que a quantidade mudou (clipe da tabela). */
  onMudou?: () => void;
}

/** Botão das etiquetas: clica e troca os tipos daquele arquivo. */
const GATILHO_ETIQUETAS = "rounded-md p-0.5 -m-0.5 text-left hover:bg-stone-100 disabled:hover:bg-transparent";

function Icone({ mime }: { mime: string }) {
  if (mime.startsWith("image/")) return <ImageIcon size={15} className="text-sky-600 shrink-0" />;
  if (mime.includes("xml")) return <FileCode2 size={15} className="text-violet-600 shrink-0" />;
  return <FileText size={15} className="text-red-600 shrink-0" />;
}

/** Validação local antes de pôr na fila (o servidor confere de novo). */
function problemaDoArquivo(f: File): string | null {
  if (!mimeDoArquivo(f.name, f.type)) return `"${f.name}": envie PDF, JPG, PNG, WEBP ou XML.`;
  if (f.size <= 0) return `"${f.name}" está vazio.`;
  if (f.size > ANEXO_MAX_BYTES) return `"${f.name}" passa de 10 MB.`;
  return null;
}

export function AnexosLancamento({ origem, lancamentoId, podeEditar, pendentes, onPendentesChange, onMudou }: Props) {
  const toast = useToast();
  const [suporta, setSuporta] = useState<boolean | null>(null);
  const [anexos, setAnexos] = useState<AnexoRow[] | null>(null);
  const [tiposNovo, setTiposNovo] = useState<TipoAnexo[]>([]);
  // Clicou em Anexar (ou arrastou) sem escolher o tipo: abre o menu.
  const [pedirTipo, setPedirTipo] = useState(0);
  const [enviando, setEnviando] = useState<string[]>([]);
  const [arrastando, setArrastando] = useState(false);
  const [excluir, setExcluir] = useState<AnexoRow | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { suportaAnexos().then(setSuporta); }, []);

  const carregar = useCallback(async () => {
    if (!lancamentoId) return;
    try {
      setAnexos(await listarAnexos(origem, lancamentoId));
    } catch (e: unknown) {
      setAnexos([]);
      toast.error("Não foi possível listar os documentos", (e as Error).message ?? String(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origem, lancamentoId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (suporta && lancamentoId) carregar();
  }, [suporta, lancamentoId, carregar]);

  /** Sem tipo escolhido, nada entra: avisa e abre o menu. */
  function faltaTipo(): boolean {
    if (tiposNovo.length > 0) return false;
    toast.warning("Escolha o tipo do documento", "Marque em \u201cSelecionar tipo(s)\u201d o que tem no arquivo \u2014 pode ser mais de um.");
    setPedirTipo((n) => n + 1);
    return true;
  }

  async function receber(lista: FileList | File[]) {
    const arquivos = Array.from(lista);
    if (arquivos.length === 0) return;
    if (faltaTipo()) return;
    const tipos = tiposNovo;
    const ruins = arquivos.map(problemaDoArquivo).filter((m): m is string => !!m);
    const bons = arquivos.filter((f) => !problemaDoArquivo(f));
    if (ruins.length) toast.error("Arquivo não aceito", ruins.join(" "));
    if (bons.length === 0) return;

    if (!lancamentoId) {
      onPendentesChange?.([...(pendentes ?? []), ...bons.map((arquivo) => ({ arquivo, tipos }))]);
      return;
    }
    setEnviando((e) => [...e, ...bons.map((f) => f.name)]);
    let ok = 0;
    for (const f of bons) {
      try {
        await enviarAnexo(origem, lancamentoId, tipos, f);
        ok++;
      } catch (e: unknown) {
        toast.error("Documento não enviado", (e as Error).message ?? String(e));
      } finally {
        setEnviando((e) => { const i = e.indexOf(f.name); return i < 0 ? e : [...e.slice(0, i), ...e.slice(i + 1)]; });
      }
    }
    if (ok > 0) {
      toast.success(ok === 1 ? "Documento anexado" : `${ok} documentos anexados`);
      await carregar();
      onMudou?.();
    }
  }

  async function mudarTipos(a: AnexoRow, tipos: TipoAnexo[]) {
    if (tipos.length === 0) {
      toast.warning("Deixe pelo menos um tipo", "Para tirar o último, marque antes o tipo certo.");
      return;
    }
    const antes = anexos;
    setAnexos((l) => (l ?? []).map((x) => (x.id === a.id ? { ...x, tipos, tipo: tipos[0] } : x)));
    try {
      await trocarTiposAnexo(a.id, tipos);
    } catch (e: unknown) {
      setAnexos(antes);
      toast.error("Não foi possível trocar o tipo", (e as Error).message ?? String(e));
    }
  }

  async function confirmarExclusao() {
    if (!excluir) return;
    setExcluindo(true);
    try {
      await excluirAnexo(excluir.id);
      toast.success("Documento excluído");
      setExcluir(null);
      await carregar();
      onMudou?.();
    } catch (e: unknown) {
      toast.error("Não foi possível excluir", (e as Error).message ?? String(e));
    } finally {
      setExcluindo(false);
    }
  }

  if (suporta === null) return null;
  if (!suporta) return null; // migration 0075 ainda não aplicada: a seção não aparece

  const lista = anexos ?? [];
  const fila = pendentes ?? [];

  return (
    <div className="space-y-2 rounded-xl border border-stone-200 p-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-medium text-stone-700 flex items-center gap-1.5">
          <Paperclip size={14} className="text-stone-400" /> Documentos
          {lancamentoId && <span className="text-xs font-normal text-stone-400">({lista.length})</span>}
        </p>
        {podeEditar && (
          <div className="flex items-center gap-2">
            <SeletorTipos value={tiposNovo} onChange={setTiposNovo} ariaLabel="Tipos do documento a anexar" abrirSinal={pedirTipo} />
            <button type="button" onClick={() => { if (!faltaTipo()) inputRef.current?.click(); }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-50">
              <Upload size={13} /> Anexar
            </button>
            <input ref={inputRef} type="file" multiple accept={ACCEPT_ANEXO} className="hidden"
              onChange={(e) => { if (e.target.files) void receber(e.target.files); e.target.value = ""; }} />
          </div>
        )}
      </div>

      {podeEditar && (
        <div
          onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
          onDragLeave={() => setArrastando(false)}
          onDrop={(e) => { e.preventDefault(); setArrastando(false); void receber(e.dataTransfer.files); }}
          className={`flex items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-2 text-center text-[11px] transition-colors ${
            arrastando ? "border-accent-400 bg-accent-50 text-accent-700" : "border-stone-200 text-stone-400"}`}
        >
          <UploadCloud size={15} className="shrink-0" />
          <span>
            Arraste os arquivos aqui (PDF, JPG, PNG, WEBP ou XML, até 10 MB)
            {tiposNovo.length > 0 ? <> — entram como <b>{rotuloTipos(tiposNovo)}</b>.</> : "."}
            {!lancamentoId && " Eles são enviados quando você salvar o lançamento."}
          </span>
        </div>
      )}

      {/* Fila do lançamento novo */}
      {!lancamentoId && fila.length > 0 && (
        <ul className="divide-y divide-stone-100">
          {fila.map((p, i) => (
            <li key={`${p.arquivo.name}-${i}`} className="flex items-center gap-2 py-1.5 text-xs">
              <Icone mime={mimeDoArquivo(p.arquivo.name, p.arquivo.type) ?? ""} />
              <span className="min-w-0 truncate text-stone-700">{p.arquivo.name}</span>
              <SeletorTipos value={p.tipos} ariaLabel={`Tipos de ${p.arquivo.name}`} classeGatilho={GATILHO_ETIQUETAS}
                gatilho={<EtiquetasTipos tipos={p.tipos} />}
                onChange={(tipos) => {
                  if (tipos.length === 0) { toast.warning("Deixe pelo menos um tipo", "Para tirar o último, marque antes o tipo certo."); return; }
                  onPendentesChange?.(fila.map((x, j) => (j === i ? { ...x, tipos } : x)));
                }} />
              <span className="ml-auto text-stone-400 shrink-0">{formatarTamanho(p.arquivo.size)}</span>
              <button type="button" title="Tirar da fila" aria-label={`Tirar ${p.arquivo.name} da fila`}
                onClick={() => onPendentesChange?.(fila.filter((_, j) => j !== i))}
                className="p-1 text-stone-400 hover:text-red-600"><X size={13} /></button>
            </li>
          ))}
        </ul>
      )}

      {/* Anexos já enviados */}
      {lancamentoId && anexos === null && (
        <p className="text-xs text-stone-400"><Loader2 size={12} className="inline-block animate-spin mr-1" /> Carregando…</p>
      )}
      {lancamentoId && anexos !== null && lista.length === 0 && enviando.length === 0 && (
        <p className="text-xs text-stone-400">Nenhum documento anexado.</p>
      )}
      {lancamentoId && lista.length > 0 && (
        <ul className="divide-y divide-stone-100">
          {lista.map((a) => {
            const tipos = tiposDoAnexo(a);
            return (
              <li key={a.id} className="flex items-center gap-2 py-1.5 text-xs">
                <Icone mime={a.mime} />
                <a href={urlAnexo(a.id)} target="_blank" rel="noopener noreferrer"
                  className="min-w-0 truncate text-stone-800 hover:underline"
                  title={`Abrir · enviado em ${formatDate(a.created_at.slice(0, 10))}${a.enviado_por_nome ? ` por ${a.enviado_por_nome}` : ""}`}>
                  {a.nome_arquivo}
                </a>
                {podeEditar ? (
                  <SeletorTipos value={tipos} onChange={(t) => void mudarTipos(a, t)} ariaLabel={`Tipos de ${a.nome_arquivo}`}
                    classeGatilho={GATILHO_ETIQUETAS} gatilho={<EtiquetasTipos tipos={tipos} />} />
                ) : (
                  <EtiquetasTipos tipos={tipos} />
                )}
                <span className="ml-auto text-stone-400 shrink-0">{formatarTamanho(Number(a.tamanho))}</span>
                <a href={urlAnexo(a.id)} target="_blank" rel="noopener noreferrer" title="Abrir" aria-label={`Abrir ${a.nome_arquivo}`}
                  className="p-1 text-stone-400 hover:text-stone-700"><Eye size={13} /></a>
                <a href={urlAnexo(a.id, true)} title="Baixar" aria-label={`Baixar ${a.nome_arquivo}`}
                  className="p-1 text-stone-400 hover:text-stone-700"><Download size={13} /></a>
                {podeEditar && (
                  <button type="button" title="Excluir" aria-label={`Excluir ${a.nome_arquivo}`} onClick={() => setExcluir(a)}
                    className="p-1 text-stone-400 hover:text-red-600">
                    <Trash2 size={13} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {enviando.length > 0 && (
        <p className="text-xs text-stone-500">
          <Loader2 size={12} className="inline-block animate-spin mr-1" />
          Enviando {enviando.length === 1 ? enviando[0] : `${enviando.length} arquivos`}…
        </p>
      )}

      <ConfirmDialog
        open={!!excluir}
        title="Excluir documento?"
        description={excluir ? `"${excluir.nome_arquivo}" será apagado do armazenamento. Não dá para desfazer.` : undefined}
        confirmText="Excluir"
        tone="danger"
        busy={excluindo}
        onConfirm={confirmarExclusao}
        onCancel={() => { if (!excluindo) setExcluir(null); }}
      />
    </div>
  );
}
