// Peças comuns das rotas /api/anexos. SÓ NO SERVIDOR.

import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ModuloKey } from "@/lib/acessos/modulos";
import type { AnexoRow } from "@/types";
import type { OrigemAnexo } from "./regras";

export const TABELA_DA_ORIGEM: Record<OrigemAnexo, "transacoes_empresa" | "transacoes_socio"> = {
  empresa: "transacoes_empresa",
  dl: "transacoes_socio",
};

export const MODULO_DA_ORIGEM: Record<OrigemAnexo, ModuloKey> = {
  empresa: "financeiro",
  dl: "distribuicao",
};

export function origemDoAnexo(a: Pick<AnexoRow, "transacao_empresa_id">): OrigemAnexo {
  return a.transacao_empresa_id ? "empresa" : "dl";
}

export function erro(status: number, mensagem: string): NextResponse {
  return NextResponse.json({ error: mensagem }, { status });
}

export const NAO_CONFIGURADO =
  "O armazenamento de anexos (Backblaze) ainda não foi configurado. Nenhum arquivo foi enviado. Avise o administrador.";

/** Cadastro do anexo pelo id (service role — a permissão é conferida na rota). */
export async function carregarAnexo(id: string): Promise<AnexoRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.from("anexos").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as AnexoRow | null) ?? null;
}
