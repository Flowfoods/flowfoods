/**
 * Montagem das telas de ficha técnica comuns ao nível 1 e à pessoa do
 * parceiro: cabeçalho da lista (com "Nova ficha" e "Importar planilha"),
 * formulário de nova/editar e a tela de importar. As rotas só resolvem
 * contexto e permissão e passam dados e actions prontos.
 */

import { FileUp, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import type { FichaNaTela, InsumoDoFormulario, PreparoDoFormularioNaTela } from '@/lib/erp/fichas';
import { formatarFator, itemParaCampo, rendimentoParaCampo } from '@/lib/erp/ficha-campos';
import { COR } from '@/lib/erp/modulos';
import { PageHeader } from '../../ui/cabecalho';
import { TrilhaDaPagina } from '../../shell/trilha';
import type { AcaoFichaUnificada, ContextoMateriaisDaFicha } from '@/lib/erp/ficha-unificada-campos';
import { BotaoOuMotivo, Voltar } from '../cadastro/partes';
import type { AcaoDeImportacao } from './estado';
import { FormFicha, type ValoresDaFicha } from './form-ficha';
import { TelaImportarFichas } from './importar';
import { urlDaFoto } from './miniatura';
import { PREFIXO_DO_PREPARO } from './prefixo';
import { classificacaoParaCampos, type AcaoBuscarClassificacao, type AcaoGerirClassificacao, type ClassificacaoDaFicha } from '@/lib/erp/ficha-secoes-campos';
import type { ContextoClassificacao } from './campos-classificacao';

/** Consultas já autorizadas pelas actions da rota; selecionados não dependem da primeira página. */
export async function carregarClassificacaoDoFormulario(buscar: AcaoBuscarClassificacao, gerir: AcaoGerirClassificacao, atual: ClassificacaoDaFicha = { secao: null, subsecao: null }): Promise<ContextoClassificacao> {
  const [secoes, subsecoes] = await Promise.all([
    buscar({ contexto: 'formulario', nivel: 'secao', selecionados: atual.secao ? [atual.secao.id] : [] }),
    atual.secao ? buscar({ contexto: 'formulario', nivel: 'subsecao', secaoId: atual.secao.id, selecionados: atual.subsecao ? [atual.subsecao.id] : [] }) : null,
  ]);
  return { atual, buscar, gerir, secoesIniciais: secoes.ok ? secoes.pagina : { itens: [], selecionados: [], proximoCursor: null }, subsecoesIniciais: subsecoes?.ok ? subsecoes.pagina : null };
}

export async function carregarClassificacaoDosFiltros(buscar: AcaoBuscarClassificacao, secao: string | null, subsecao: string | null) {
  const [secoes, subsecoes] = await Promise.all([
    buscar({ contexto: 'filtro', nivel: 'secao', selecionados: secao && secao !== 'sem' ? [secao] : [] }),
    secao && secao !== 'sem' ? buscar({ contexto: 'filtro', nivel: 'subsecao', secaoId: secao, selecionados: subsecao && subsecao !== 'sem' ? [subsecao] : [] }) : null,
  ]);
  return { buscar, secoesIniciais: secoes.ok ? secoes.pagina : { itens: [], selecionados: [], proximoCursor: null }, subsecoesIniciais: subsecoes?.ok ? subsecoes.pagina : null };
}

export function CabecalhoDasFichas({
  subtitulo,
  base,
  podeEditar,
  temCatalogoIfood,
  bloqueio,
  children,
  de,
}: {
  subtitulo: string;
  base: string;
  /** Só para quem cria e edita fichas. */
  podeEditar: boolean;
  temCatalogoIfood?: boolean;
  bloqueio: string | null;
  children: ReactNode;
  de?: string;
}) {
  return (
    <PageHeader
      icone="fichas"
      cor={COR.fichas}
      titulo="Fichas técnicas"
      subtitulo={subtitulo}
      acao={
        (podeEditar || temCatalogoIfood) && <>
          {temCatalogoIfood && <BotaoOuMotivo href={`${base}/ofertas-ifood`} bloqueio={null}>Ofertas do iFood</BotaoOuMotivo>}
          {podeEditar && <>
            <BotaoOuMotivo href={`${base}/importar`} bloqueio={bloqueio}>
              <FileUp size={16} aria-hidden />
              Importar planilha
            </BotaoOuMotivo>
            <BotaoOuMotivo href={`${base}/nova${de ? `?de=${encodeURIComponent(de)}` : ''}`} bloqueio={bloqueio} variante="primario">
              <Plus size={16} aria-hidden />
              Nova ficha
            </BotaoOuMotivo>
          </>}
        </>
      }
    >
      {children}
    </PageHeader>
  );
}

export function TelaFormFicha({
  ficha,
  base,
  contexto,
  acao,
  opcoes,
  preparos,
  bloqueio,
  novoInsumo,
  verCustos,
  classificacao,
  de = '',
  materiais = null,
  verFichas = true,
}: {
  /** Ausente = nova. */
  ficha?: FichaNaTela;
  base: string;
  contexto: string;
  acao: AcaoFichaUnificada;
  opcoes: InsumoDoFormulario[];
  preparos: PreparoDoFormularioNaTela[];
  /** O servidor já retirou os valores das opções quando esta permissão não existe. */
  verCustos: boolean;
  bloqueio: string | null;
  novoInsumo?: string;
  classificacao?: ContextoClassificacao;
  de?: string;
  materiais?: ContextoMateriaisDaFicha | null;
  verFichas?: boolean;
}) {
  const rende = ficha && rendimentoParaCampo(ficha.rendimentoMilesimos, ficha.unidadeRendimento, ficha.tipo);
  const inicial: ValoresDaFicha | undefined = ficha && {
    nome: ficha.nome,
    tipo: ficha.tipo,
    descricao: ficha.descricao ?? '',
    modoPreparo: ficha.modoPreparo ?? '',
    passos: ficha.passosPreparo,
    rendimento: rende!.texto,
    rendimentoUnidade: rende!.em,
    itens: ficha.itens.map((i) => ({
      escolha: i.subfichaId ? `${PREFIXO_DO_PREPARO}${i.subfichaId}` : (i.insumoId ?? ''),
      ...itemParaCampo(i.quantidadeMilesimos, i.unidade),
      fator: i.fatorCorrecaoMilesimos === 1000 ? '' : formatarFator(i.fatorCorrecaoMilesimos),
    })),
    validades: ficha.validades,
    consumoImediato: ficha.consumoImediato,
    classificacao: classificacao ? classificacaoParaCampos(classificacao.atual) : undefined,
    materiais: materiais?.linhas.map((l, chave) => ({ ...l, chave })),
    versaoMateriais: materiais?.versao,
    versaoDaFicha: ficha.versao,
  };
  const busca = de ? `?de=${encodeURIComponent(de)}` : '';
  const volta = !verFichas ? base.replace(/\/fichas$/, '') : ficha ? `${base}/${ficha.id}${busca}` : `${base}${de ? `?${de}` : ''}`;
  return (
    <div className="mx-auto max-w-4xl space-y-6 xl:max-w-6xl">
      <TrilhaDaPagina itens={ficha ? [{ rotulo: ficha.nome, ...(verFichas ? { href: volta } : {}) }, { rotulo: 'Editar' }] : [{ rotulo: 'Nova ficha' }]} />
      <Voltar href={volta}>{!verFichas ? 'Voltar para o início' : ficha ? `Voltar para ${ficha.nome}` : 'Voltar para a lista'}</Voltar>
      <PageHeader
        icone="fichas"
        cor={COR.fichas}
        titulo={ficha ? 'Editar ficha' : 'Nova ficha técnica'}
        subtitulo={ficha ? `${contexto} · ${ficha.nome}` : `${contexto} · receita da rede, vale para todas as lojas`}
      />
      <FormFicha
        verCustos={verCustos}
        acao={acao}
        modo={ficha ? 'editar' : 'criar'}
        base={base}
        aqui={`${ficha ? `${base}/${ficha.id}/editar` : `${base}/nova`}${busca}`}
        cancelar={volta}
        opcoes={opcoes}
        preparos={preparos}
        inicial={inicial}
        fotoAtual={verFichas && ficha?.foto ? urlDaFoto(base, ficha.id, ficha.foto) : null}
        temFotoAtual={!!ficha?.foto}
        versao={ficha?.versao}
        bloqueio={bloqueio}
        novoInsumo={novoInsumo}
        classificacao={classificacao}
        de={de}
        materiais={materiais}
        podeConferirPrecos={verFichas && verCustos}
      />
    </div>
  );
}

export function TelaImportar({
  base,
  contexto,
  acaoPrevia,
  acaoImportar,
  novoInsumo,
  bloqueio,
}: {
  base: string;
  contexto: string;
  acaoPrevia: AcaoDeImportacao;
  acaoImportar: AcaoDeImportacao;
  novoInsumo?: string;
  bloqueio: string | null;
}) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <TrilhaDaPagina itens={[{ rotulo: 'Importar planilha' }]} />
      <Voltar href={base}>Voltar para a lista</Voltar>
      <PageHeader
        icone="fichas"
        cor={COR.fichas}
        titulo="Importar fichas"
        subtitulo={`${contexto} · várias fichas de uma vez; reimportar não duplica`}
      />
      <TelaImportarFichas acaoPrevia={acaoPrevia} acaoImportar={acaoImportar} base={base} novoInsumo={novoInsumo} bloqueio={bloqueio} />
    </div>
  );
}
