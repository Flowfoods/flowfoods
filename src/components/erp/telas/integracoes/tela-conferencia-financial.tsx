import Link from 'next/link';
import type { ContextoDoParceiro } from '@/lib/erp/contexto';
import { hojeNoRio } from '@/lib/erp/compra-campos';
import { rotularOrigensDaConsultoria } from '@/lib/erp/consultoria-rotulos';
import { COR } from '@/lib/erp/modulos';
import { lerConferenciaFinancial, type ResultadoConferenciaFinancial } from '@/lib/integracoes/core/conferencia-financial';
import { ROTULO_DO_ESTADO } from '@/lib/integracoes/core/estados';
import { montarExemploConferenciaFinancial } from '@/lib/integracoes/ifood/financial-v3-exemplo-conferencia';
import { modeloManifestoFinancial } from '@/lib/integracoes/ifood/financial-v3-modelo-manifesto';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { BotaoFiltro } from '@/components/erp/ui/filtro-popup';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Aviso, Painel, Selo, Vazio } from '@/components/erp/ui/superficies';
import { ExemploDeConferencia } from './exemplo-conferencia-financial';
import { EnvioFontesFinancial, type ConexaoParaEnvio } from './envio-fontes-financial';
import { RecibosFontesFinancial } from './recibos-fontes-financial';
import { FiltroConferenciaFinancial } from './filtro-conferencia-financial';
import { LeiturasEventosFinancial } from './leituras-eventos-financial';
import { formatarCompetenciaFinancial } from './medidas-conferencia-financial';

type Consulta = Extract<ResultadoConferenciaFinancial, { ok: true }>;
type Busca = Record<string, string | string[] | undefined>;
type ContextoDaConferencia = Pick<ContextoDoParceiro, 'cliente' | 'alcance'> & {
  parceiro: Pick<ContextoDoParceiro['parceiro'], 'id' | 'homologacaoDeIntegracao'>;
};

const falhasDoEnvio: Record<string, string> = {
  '400': 'Selecione a loja, a conexão e a competência e envie os dois arquivos preenchidos.',
  '403': 'O envio exige acesso de escrita na central e liberação para esta loja.',
  '409': 'Confira se a conexão e o módulo Financial continuam disponíveis para esta loja.',
  '413': 'Cada arquivo pode ter até 2 MiB.',
  '415': 'Escolha o CSV.gz e o manifesto JSON no formulário da central.',
  '422': 'Confira a identificação, as contagens, as páginas de eventos e as vigências do manifesto com o arquivo mensal. Cada evento com impacto no repasse exige BRL na página ou em amount.currency da resposta original.',
};

function conexoesParaEnvio(consulta: Consulta, parceiroId: string): ConexaoParaEnvio[] {
  const { loja, competencia, ambiente } = consulta;
  if (!loja) return [];
  return consulta.conexoes.flatMap(c => {
    if (!c.merchantDoModelo) return [];
    const modelo = modeloManifestoFinancial({ parceiroId, lojaId: loja.id, conexaoId: c.id,
      merchantId: c.merchantDoModelo, competencia, ambiente });
    const json = Buffer.from(JSON.stringify(modelo, null, 2), 'utf8').toString('base64');
    return [{ id: c.id, nome: c.nome, modeloHref: `data:application/json;charset=utf-8;base64,${json}` }];
  });
}

function ConsultaDaLoja({ consulta, base, retornoLeituras, conexao }: {
  consulta: Consulta; base: string; retornoLeituras: string; conexao?: string;
}) {
  const { lojas, loja, competencia, ambiente, conexoes, filtroEventos } = consulta;
  if (!loja) return <Painel semRespiro><Vazio titulo="Nenhuma loja disponível">A consulta precisa de uma loja no seu acesso.</Vazio></Painel>;
  const rotuloAmbiente = ambiente === 'TEST' ? 'Teste' : 'Produção';
  const opcoes = rotularOrigensDaConsultoria((filtroEventos?.origens ?? []).map(o => ({
    id: o.conexaoId, rotulo: o.nomeMarca && o.nomeMarca !== o.nomeConexao ? `${o.nomeMarca} · ${o.nomeConexao}` : o.nomeConexao,
  })));
  const origem = filtroEventos?.conexaoId ? opcoes.find(o => o.id === filtroEventos.conexaoId)?.id ?? '' : '*';
  // Limpar mantém a loja e o destino dos arquivos. O asterisco separa a leitura do antigo parâmetro de envio.
  const limpar = new URLSearchParams({ loja: loja.id });
  if (conexao) {
    limpar.set('conexao', conexao);
    if (filtroEventos) limpar.set('fonteLeitura', '*');
  }
  const filtrado = competencia !== hojeNoRio().slice(0, 7) || !!filtroEventos?.conexaoId;
  return <>
    <BotaoFiltro id="financial-filtro">
      <FiltroConferenciaFinancial base={base} lojas={lojas} loja={loja.id} competencia={competencia} conexao={conexao}
        leituras={filtroEventos ? { opcoes, origem } : null} limparHref={filtrado ? `${base}?${limpar}` : undefined} />
    </BotaoFiltro>
    {ambiente === 'PRODUCAO' && <LeiturasEventosFinancial opcoes={opcoes} loja={loja} competencia={competencia} evidenciasEventos={consulta.evidenciasEventos}
      tentativasColeta={consulta.tentativasColeta} filtroEventos={consulta.filtroEventos} retorno={retornoLeituras} />}
    <Painel titulo="Pacotes mensais de arquivos" subtitulo={`${loja.nome} · ${formatarCompetenciaFinancial(competencia)} · ${rotuloAmbiente}`}
      acessorio={<Selo>{consulta.fonteMensal === 'SEM_DADOS' ? 'Sem dados' : 'Recebido para conferência'}</Selo>}>
      <p className="text-sm text-texto">{consulta.fonteMensal === 'SEM_DADOS'
        ? 'Nenhum pacote Financial recebido para esta loja e competência.'
        : 'Abra cada recibo para consultar as fontes apresentadas. A conciliação da competência segue pendente.'}</p>
    </Painel>
    <Painel titulo="Cadastro atual das conexões" subtitulo={`Ambiente do parceiro · ${rotuloAmbiente}`}>
      {conexoes.length === 0 ? <p className="text-sm text-suave">Nenhuma conexão iFood cadastrada nesta loja e ambiente.</p>
        : <ul className="divide-y divide-linha">
          {conexoes.map(c => <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0">
            <span className="min-w-0 break-words text-sm font-medium">{c.nome}</span>
            <span className="text-[13px] text-suave">{c.estado === 'ATIVA' ? 'Conexão ativa' : 'Conexão desligada'} · Financial {c.estadoFinancial ? ROTULO_DO_ESTADO[c.estadoFinancial].toLocaleLowerCase('pt-BR') : 'sem módulo cadastrado'}</span>
          </li>)}
        </ul>}
    </Painel>
  </>;
}

export async function TelaConferenciaFinancial({ ctx, central, busca, permitirEnvio = false }: {
  ctx: ContextoDaConferencia;
  central: string;
  busca: Busca;
  permitirEnvio?: boolean;
}) {
  const base = `${central}/financial`;
  // Os links antigos de produção indicavam a marca com "conexao", também usado no envio de arquivos.
  const fonteSolicitada = busca.fonteLeitura ?? (ctx.parceiro.homologacaoDeIntegracao ? undefined : busca.conexao);
  const conexaoLeitura = fonteSolicitada === '*' ? undefined : fonteSolicitada;
  const consulta = await lerConferenciaFinancial(ctx.cliente, ctx.alcance,
    { parceiroId: ctx.parceiro.id, homologacaoDeIntegracao: ctx.parceiro.homologacaoDeIntegracao },
    { lojaId: busca.loja, competencia: busca.competencia, ...(busca.pagina !== undefined && { paginaRecibos: busca.pagina }),
      ...(ctx.alcance.nivel === 'FLOWFOODS' && busca.recibo !== undefined && { reciboId: busca.recibo }),
      ...(conexaoLeitura !== undefined && { conexaoLeitura }), ...(busca.antesLeitura !== undefined && { antesLeitura: busca.antesLeitura }) });
  const parametros = new URLSearchParams();
  if (consulta.ok && consulta.loja) {
    parametros.set('loja', consulta.loja.id);
    parametros.set('competencia', consulta.competencia);
  }
  const parametrosLeituras = new URLSearchParams(parametros);
  if (consulta.ok && typeof busca.conexao === 'string' && consulta.conexoes.some(c => c.id === busca.conexao)) {
    parametrosLeituras.set('conexao', busca.conexao);
  }
  const retornoLeituras = `${base}?${parametrosLeituras}`;
  if (consulta.ok && consulta.filtroEventos) {
    if (consulta.filtroEventos.conexaoId) parametros.set('fonteLeitura', consulta.filtroEventos.conexaoId);
    else if (busca.fonteLeitura === '*') parametros.set('fonteLeitura', '*');
    if (consulta.filtroEventos.antes) parametros.set('antesLeitura', consulta.filtroEventos.antes);
  }
  const urlDaConsulta = (conexao?: string) => {
    const consultaUrl = new URLSearchParams(parametros);
    if (conexao) {
      if (consulta.ok && consulta.filtroEventos && !consultaUrl.has('fonteLeitura')) consultaUrl.set('fonteLeitura', '*');
      consultaUrl.set('conexao', conexao);
    }
    return consultaUrl.size ? `${base}?${consultaUrl}` : base;
  };
  const retorno = urlDaConsulta(parametrosLeituras.get('conexao') ?? undefined);
  const cenario = busca.exemplo;
  const falha = ctx.alcance.nivel === 'FLOWFOODS' && typeof busca.erroEnvio === 'string' && Object.hasOwn(falhasDoEnvio, busca.erroEnvio)
    ? falhasDoEnvio[busca.erroEnvio] : undefined;
  const reciboVisivel = ctx.alcance.nivel === 'FLOWFOODS' && consulta.ok && typeof busca.recibo === 'string'
    ? consulta.recibos.itens.find(r => r.id === busca.recibo) : undefined;
  const envio = permitirEnvio && ctx.alcance.nivel === 'FLOWFOODS' && consulta.ok && cenario === undefined
    ? conexoesParaEnvio(consulta, ctx.parceiro.id) : [];
  const selecionada = busca.conexao === undefined ? envio[0] : envio.find(c => c.id === busca.conexao);
  const retornoDaConexao = selecionada ? urlDaConsulta(selecionada.id) : retorno;
  const valido = cenario === 'conforme' || cenario === 'divergente' || cenario === 'incompleto';
  const exemplo = consulta.ok && consulta.loja && valido ? await montarExemploConferenciaFinancial(cenario) : null;
  const hrefDaCentral = consulta.ok && consulta.loja ? `${central}?loja=${encodeURIComponent(consulta.loja.id)}` : central;
  return <div className="min-w-0 space-y-5">
    <Voltar href={exemplo ? retorno : hrefDaCentral}>{exemplo ? 'Voltar à consulta da loja' : 'Voltar para Integrações'}</Voltar>
    <PageHeader icone="canais" cor={ctx.alcance.nivel === 'FLOWFOODS' ? COR.parceiros : COR.integracao}
      titulo={exemplo ? 'Exemplo de conferência Financial' : 'Conferência financeira do iFood'}
      subtitulo={exemplo ? `${exemplo.nomeLoja} · ${formatarCompetenciaFinancial(exemplo.competencia)}` : 'Repasses, taxas e antecipações por loja e competência'} />
    {!consulta.ok ? <>
      <Aviso tom="alerta" titulo="Consulta indisponível">{consulta.mensagem}</Aviso>
      {(consulta.motivo === 'filtro-invalido' || consulta.motivo === 'sem-permissao') && <Link href={base} className={classeDeBotao('secundario')}>Limpar filtros</Link>}
    </> : exemplo ? <ExemploDeConferencia exemplo={exemplo} retorno={retorno} />
      : consulta.loja && cenario !== undefined ? <>
        <Aviso tom="alerta" titulo="Cenário inválido">Escolha um dos exemplos disponíveis na consulta.</Aviso>
        <Link href={retorno} className={classeDeBotao('secundario')}>Voltar à consulta da loja</Link>
      </> : <>
        {falha && <div id="aviso-envio"><Aviso tom="alerta" titulo="Confira o envio">{falha}</Aviso></div>}
        {reciboVisivel && <Aviso titulo="Recibo disponível na consulta">Pacote recebido para conferência. Recibo {reciboVisivel.id}.</Aviso>}
        <ConsultaDaLoja consulta={consulta} base={base} retornoLeituras={retornoLeituras} conexao={parametrosLeituras.get('conexao') ?? undefined} />
        {consulta.loja && <RecibosFontesFinancial consulta={consulta} retorno={retornoDaConexao} destaque={reciboVisivel?.id} />}
        {consulta.loja && envio.length > 0 && <Painel id="envio-fontes" titulo="Registrar fontes para conferência"
          subtitulo="Envio manual pela central FlowFoods · até 2 MiB por arquivo.">
          <div className="space-y-4">
            <div className="text-sm"><p className="font-semibold">Conexão iFood</p>
              {envio.length === 1 && selecionada ? <p className="mt-1">{selecionada.nome}</p>
                : <nav aria-label="Escolher conexão iFood para envio" className="mt-1 flex flex-wrap gap-2">
                  {envio.map(c => <Link key={c.id} prefetch={false} aria-current={selecionada?.id === c.id ? 'page' : undefined}
                    href={`${urlDaConsulta(c.id)}#envio-fontes`}
                    className={classeDeBotao(selecionada?.id === c.id ? 'primario' : 'secundario')}>{c.nome}</Link>)}
                </nav>}
            </div>
            {selecionada ? <EnvioFontesFinancial key={retornoDaConexao} conexao={selecionada} base={base}
              loja={consulta.loja.id} competencia={consulta.competencia} retorno={retornoDaConexao}
              fonteLeitura={consulta.filtroEventos ? consulta.filtroEventos.conexaoId ?? '*' : undefined}
              antesLeitura={consulta.filtroEventos?.antes ?? undefined} />
              : <Aviso tom="alerta" titulo="Escolha uma conexão disponível">O modelo e o envio usam a conexão selecionada.</Aviso>}
          </div>
        </Painel>}
        {consulta.loja && <Link prefetch={false} href={`${retorno}&exemplo=conforme`} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>Ver exemplo com dados simulados</Link>}
      </>}
  </div>;
}
