/**
 * Busca ⌘K do shell: o que ela encontra sem ir ao servidor — as telas e as ações do menu de quem busca e, no nível 1, os
 * parceiros. Puro, testável.
 *
 * Os nomes curtos e sinônimos (`termos` das áreas e abas, plano de módulos de 11/11/2026: "Financeiro" para Faturamento e
 * DRE, "Gestão" para Rede e Equipe, "Configurações" para Lojas e marcas, Integrações e Equipe, "iFood" e "Integração" para
 * Integrações, "Analytics" para o hub; desde a decisão 539, "Cadastros" e "Cardápio" para a Ficha Técnica e "Cadastros"
 * para os Insumos, os nomes da área antiga) só ajudam a ACHAR: não aparecem na lista nem criam destino, e vêm depois do que já
 * casava pelo nome. Os resultados saem do menu da pessoa, então quem não vê a tela no menu não a acha pela busca, e módulo
 * sem tela ("Em breve") não vira resultado.
 */

import { acoesDaNavegacao, telasDaNavegacao, type Navegacao } from './modulos';

export interface LocalDaBusca {
  tipo: 'tela' | 'acao' | 'parceiro';
  rotulo: string;
  detalhe: string;
  href: string;
  /** Nomes curtos e sinônimos, só para achar (não aparecem). */
  termos?: string;
}

/** Sem acento e em minúsculas: "Gestão" acha "gestao", "Integração" acha "integracao". */
export function normalizarBusca(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

const juntar = (termos: readonly string[] | undefined) => (termos?.length ? { termos: termos.join(' · ') } : {});

/** As telas e as ações de um menu, na ordem dele (sem o hub). */
function telasEAcoes(nav: Navegacao): LocalDaBusca[] {
  return [
    ...telasDaNavegacao(nav).map((t) => ({
      tipo: 'tela' as const,
      rotulo: t.rotulo,
      // B0.1: só no nível 1 o item pode vir marcado; o estado vai no detalhe, em texto.
      detalhe: `${t.modulo} · ${t.subtitulo}${t.naoLiberado ? ' · Não liberado para este parceiro' : ''}`,
      href: t.href,
      ...juntar(t.termos),
    })),
    // Ações das áreas que a pessoa vê E pode fazer (o filtro é de `modulosDoParceiro`; aqui só se lista).
    ...acoesDaNavegacao(nav).map((a) => ({
      tipo: 'acao' as const,
      rotulo: a.rotulo,
      detalhe: `${a.modulo} · ${a.subtitulo}${a.naoLiberado ? ' · Não liberado para este parceiro' : ''}`,
      href: a.href,
      ...juntar(a.termos),
    })),
  ];
}

/**
 * As telas (com o hub), as ações e os parceiros que a busca conhece, na ordem do menu. Na operação aberta pelo Barney
 * (B0.1), depois das do ERP do parceiro vêm a volta à ficha dele e as telas da gestão (Comercial, Clientes, Parceiros
 * Flow): saíram do menu da operação, não do alcance do nível 1.
 */
export function locaisDaNavegacao(
  nav: Navegacao,
  parceiros: readonly { slug: string; nome: string; rotuloStatus: string }[] | null,
): LocalDaBusca[] {
  const telas: LocalDaBusca[] = [
    { tipo: 'tela', rotulo: nav.inicio.titulo, detalhe: 'Início', href: nav.inicio.href, ...juntar(nav.inicio.termos) },
    ...telasEAcoes(nav),
  ];
  const daGestao: LocalDaBusca[] = nav.viaBarney
    ? [
        // "Ficha" no ERP é a ficha técnica: o destino é a linha do parceiro na lista de Parceiros Flow, e é isso que se diz.
        { tipo: 'tela', rotulo: 'Voltar ao Barney', detalhe: `Barney · ${nav.viaBarney.parceiro} em Parceiros Flow`, href: nav.viaBarney.voltar },
        // O Início da gestão: o logo, o Início do menu e a trilha levam ao hub do parceiro; a busca mantém o caminho de um passo.
        {
          tipo: 'tela',
          rotulo: `${nav.viaBarney.inicioDaGestao.titulo} do Barney`,
          detalhe: `Barney · ${nav.viaBarney.inicioDaGestao.subtitulo}`,
          href: nav.viaBarney.inicioDaGestao.href,
        },
        ...telasEAcoes({ ...nav, modulos: nav.viaBarney.gestao }),
      ]
    : [];
  const dosParceiros: LocalDaBusca[] = (parceiros ?? []).map((p) => ({
    tipo: 'parceiro',
    rotulo: p.nome,
    detalhe: p.rotuloStatus,
    href: `/rodolfo/erp/${p.slug}`,
  }));
  return [...telas, ...daGestao, ...dosParceiros];
}

/**
 * Se o termo procurado é o começo de um nome curto/sinônimo, ou de uma palavra dele ("fin" acha Financeiro; "está" não
 * acha Gestão, nem "cad" acha um nome que só contém essas letras no meio).
 */
function casaComTermos(termos: string, termo: string): boolean {
  const nomes = ` ${normalizarBusca(termos).replace(/\s*·\s*/g, ' ').replace(/\s+/g, ' ')}`;
  return nomes.includes(` ${termo}`);
}

/**
 * O que responde ao termo, sem termo, só as telas. Primeiro o que casa pelo nome ou pelo detalhe (área · função), como sempre
 * foi, na ordem do menu; DEPOIS o que só casa por um nome curto/sinônimo. Assim os sinônimos só acrescentam: o primeiro
 * resultado (o do Enter) e os que cabiam na lista continuam os de antes ("indicadores" segue abrindo Produção › Indicadores,
 * "resultado" segue abrindo o DRE).
 */
export function filtrarLocais<T extends { tipo: string; rotulo: string; detalhe: string; termos?: string }>(locais: readonly T[], q: string): T[] {
  const termo = normalizarBusca(q.trim()).replace(/\s+/g, ' ');
  if (!termo) return locais.filter((r) => r.tipo === 'tela');
  // Espaços repetidos contam como um só, na consulta e no texto (um nome de parceiro com espaço duplo continua achado).
  const pelaTela = (r: T) => normalizarBusca(`${r.rotulo} ${r.detalhe}`).replace(/\s+/g, ' ').includes(termo);
  const direto = locais.filter(pelaTela);
  const soPeloTermo = locais.filter((r) => !pelaTela(r) && !!r.termos && casaComTermos(r.termos, termo));
  return [...direto, ...soPeloTermo];
}
