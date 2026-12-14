"use client";
// Nome da "Conta bancária de origem – Distribuição de Lucros" (Configurações →
// Automações, migration 0069) para os textos das telas. Regra central pedida
// pela Adri em 30-out: trocou a conta lá, os textos acompanham. Sem a chave
// (antes da 0069) ou vazia, vale o CORA, como era até out-2026.
//
// 13-dez-2026: sem cache entre telas. O cache do módulo nunca era renovado, então
// o cabeçalho da DL continuava com a conta antiga até o F5 (lista do Humberley,
// item 4). São duas consultas pequenas por abertura de tela.
import { useEffect, useState } from "react";
import { obterConfigApp, CONFIG_DL_CONTA_ORIGEM } from "@/lib/queries/configuracoes";
import { listarContasEmpresa } from "@/lib/queries/bancos";

async function carregar(): Promise<string> {
  const [id, contas] = await Promise.all([obterConfigApp(CONFIG_DL_CONTA_ORIGEM, ""), listarContasEmpresa()]);
  const conta = contas.find((c) => c.id === id && c.ativa)
    ?? contas.find((c) => c.ativa && /cora/i.test(c.banco ?? c.nome));
  return conta?.apelido?.trim() || conta?.nome || "Cora";
}

export function useContaOrigemDL(): string {
  const [nome, setNome] = useState("Cora");
  useEffect(() => {
    let vivo = true;
    carregar()
      .then((n) => { if (vivo) setNome(n); })
      .catch(() => { /* fica o padrão */ });
    return () => { vivo = false; };
  }, []);
  return nome;
}
