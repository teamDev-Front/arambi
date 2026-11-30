// Competência da Capa do sócio quando ela sai de um RECORTE (lançamentos
// tagueados e/ou selecionados na tela Distribuição de Lucro).
//
// Pedido da Adri (WhatsApp 30-nov-2026): gerar as capas de dezembro ainda em
// novembro. Até aqui o recorte era cruzado com a competência do filtro (ou com
// o mês corrente, com o filtro em "Todas"), e os tagueados de dezembro sumiam:
// a capa saía zerada. Agora o recorte vale para QUALQUER competência, e o mês
// da capa (selo automático e período) sai dos próprios lançamentos escolhidos.
//
// Módulo puro (sem supabase): o servidor (rota do PDFMonkey) e a tela (prévia
// do modal) usam a mesma regra.

const RE_MES = /^\d{4}-\d{2}$/;

/**
 * Competência da capa a partir das competências ("YYYY-MM") dos lançamentos do
 * recorte: uma só → ela; mais de uma → a MAIS RECENTE (capa antecipada); nenhuma
 * (o recorte não tem lançamento deste sócio) → `padrao`.
 */
export function competenciaDaCapaSocio(
  meses: ReadonlyArray<string | null | undefined>,
  padrao: string,
): string {
  const validos = Array.from(new Set(meses.filter((m): m is string => !!m && RE_MES.test(m)))).sort();
  return validos.length > 0 ? validos[validos.length - 1] : padrao;
}

/** Competências distintas, em ordem crescente (para a prévia do modal). */
export function competenciasDistintas(meses: ReadonlyArray<string | null | undefined>): string[] {
  return Array.from(new Set(meses.filter((m): m is string => !!m && RE_MES.test(m)))).sort();
}
