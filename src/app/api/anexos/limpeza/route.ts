// GET /api/anexos/limpeza — rotina diária (Vercel Cron, ver vercel.json).
// Apaga do Backblaze B2 e da tabela os anexos que ficaram sem dono:
//   • lançamento que saiu de vez (expurgo ou descarte da Lixeira);
//   • envio que nunca foi confirmado (pendente há mais de 1 dia).
// A lista vem de fn_anexos_orfaos() (migration 0075).
//
// Autenticação: a Vercel manda "Authorization: Bearer <CRON_SECRET>". Sem a
// variável CRON_SECRET configurada, a rota não roda (503).

import { type NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { apagarArquivo, configB2 } from "@/lib/anexos/b2";
import { registrarLog } from "@/lib/acessos/servidor";
import type { AnexoRow } from "@/types";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo) return NextResponse.json({ error: "CRON_SECRET não configurado." }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${segredo}`) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const cfg = configB2();
  if (!cfg) return NextResponse.json({ ok: true, ignorado: "B2 não configurado" });

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("fn_anexos_orfaos" as never);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const orfaos = (data ?? []) as AnexoRow[];

  let apagados = 0;
  const falhas: string[] = [];
  for (const a of orfaos.slice(0, 200)) {
    try {
      await apagarArquivo(cfg, a.storage_key);
      const { error: errDel } = await admin.from("anexos").delete().eq("id", a.id);
      if (errDel) throw new Error(errDel.message);
      apagados++;
    } catch (e) {
      falhas.push(`${a.id}: ${(e as Error).message}`);
    }
  }

  if (apagados > 0 || falhas.length > 0) {
    await registrarLog({
      tipo: "system",
      acao: "anexos_limpeza",
      descricao: `Limpeza de anexos: ${apagados} apagado(s), ${falhas.length} falha(s).`,
      metadados: { apagados, falhas: falhas.slice(0, 20) },
      req,
    });
  }
  return NextResponse.json({ ok: falhas.length === 0, encontrados: orfaos.length, apagados, falhas: falhas.length });
}
