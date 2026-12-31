/**
 * Central de Integrações (INT-1.8, primeira parte; decisão 490) — um parceiro, no nível 1: liberação do módulo Integração,
 * marca de parceiro de testes, lojas do iFood ligadas às Lojas e marcas dele, o estado de cada módulo e o histórico. Tudo do
 * parceiro passa pelo portão dele (`exigirParceiro`); parceiro suspenso ou em rascunho só lê.
 *
 * A Central solicita releitura por fonte e dia. A coleta autorizada pertence ao worker.
 */

import Link from 'next/link';
import { HistoricoRecolhivel } from '@/components/erp/telas/historico/historico-recolhivel';
import { exigirParceiro } from '@/lib/erp/contexto';
import { ENTIDADES_DE_INTEGRACAO, listarHistorico } from '@/lib/erp/historico';
import { liberacoesDoParceiro } from '@/lib/erp/liberacao';
import { COR } from '@/lib/erp/modulos';
import { listarApps } from '@/lib/integracoes/core/apps';
import { ROTULO_DO_AMBIENTE, ROTULO_DO_MODULO } from '@/lib/integracoes/core/campos';
import { conexoesDoParceiro } from '@/lib/integracoes/core/conexoes';
import { prepararDecisaoCatalog } from '@/lib/integracoes/core/emissao-catalog-producao';
import { temInventarioSalvo } from '@/lib/integracoes/core/inventario-salvo';
import { ROTULO_DO_ESTADO, transicao } from '@/lib/integracoes/core/estados';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { Aviso, Contagem, Painel, Selo, Vazio } from '@/components/erp/ui/superficies';
import { ListaHistorico } from '@/components/erp/telas/historico/lista-historico';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { TrilhaDaPagina } from '@/components/erp/shell/trilha';
import { AvisoDoFeito } from '../aviso-feito';
import { FormAcoesDoModulo, FormDecisaoCatalog, FormDesligar, FormEncerrarCatalog, FormHomologacao, FormLiberacao, FormLigarLoja, FormPrepararModulo, FormReleituraAnalytics } from '../forms';
import { ACOES_NA_TELA, ehCodigoFeito, FEITO, QUANDO, TOM_DO_ESTADO } from '../rotulos';
import { lerSituacaoAnalyticsDaLoja } from '@/lib/integracoes/core/situacao-analytics';
import { PainelSituacaoAnalytics } from '@/components/erp/telas/integracoes/painel-situacao-analytics';
import { LINK_DE_TEXTO } from '@/components/erp/ui/estilos';

export const dynamic = 'force-dynamic';

export default async function IntegracoesDoParceiroNoNivel1(
  props: { params: Promise<{ slug: string }>; searchParams?: Promise<{ feito?: string; loja?: string | string[]; dia?: string | string[] }> }
) {
  const searchParams = (await props.searchParams) ?? {};
  const params = await props.params;
  const ctx = await exigirParceiro(params.slug);
  const { parceiro, cliente } = ctx;
  const [liberacoes, conexoes, apps, lojas, marcas, historico, situacao] = await Promise.all([
    liberacoesDoParceiro(cliente),
    conexoesDoParceiro(cliente),
    listarApps(),
    cliente.loja.findMany({ where: { ativa: true }, select: { id: true, nome: true }, orderBy: { nome: 'asc' } }),
    cliente.marca.findMany({ where: { ativa: true }, select: { id: true, nome: true }, orderBy: { nome: 'asc' } }),
    listarHistorico(cliente, { entidades: [...ENTIDADES_DE_INTEGRACAO], verIntegracao: true, verPrecos: false, limite: 20 }),
    lerSituacaoAnalyticsDaLoja(cliente, ctx.alcance,
      { parceiroId: parceiro.id, homologacaoDeIntegracao: parceiro.homologacaoDeIntegracao },
      { lojaId: searchParams.loja, dia: searchParams.dia }),
  ]);
  const integracao = liberacoes.find((l) => l.modulo === 'integracao');
  const liberado = integracao?.liberado ?? false;
  const lojaDaConsulta = situacao.ok ? situacao.situacao?.loja.id : undefined;
  const centralHref = `/rodolfo/integracoes/${encodeURIComponent(parceiro.slug)}`;
  const consultaDaLoja = lojaDaConsulta && searchParams.loja === lojaDaConsulta && lojas.some(loja => loja.id === lojaDaConsulta)
    ? `?loja=${encodeURIComponent(lojaDaConsulta)}` : '';
  const painelHref = `${centralHref}/analytics${lojaDaConsulta ? `?loja=${encodeURIComponent(lojaDaConsulta)}` : ''}`;
  const ambiente = parceiro.homologacaoDeIntegracao ? 'TEST' : 'PRODUCAO';
  const appPorId = new Map(apps.map((a) => [a.id, a]));
  const ligadas = conexoes.filter((c) => c.estado === 'ATIVA');
  const desligadas = conexoes.filter((c) => c.estado === 'DESLIGADA');
  const podeEscrever = ctx.podeEscrever;
  const catalogos = conexoes.flatMap(c => c.modulos.filter(m => m.modulo === 'CATALOG'));
  const consultas = new Map(await Promise.all(catalogos.map(async m => [m.id, await prepararDecisaoCatalog(ctx, m.id)] as const)));
  const disponiveis = new Map(await Promise.all(catalogos.map(async m => [m.id, await temInventarioSalvo(ctx, m.id)] as const)));
  function consultaCatalogo(moduloId: string, c: (typeof conexoes)[number]) {
    const consulta = consultas.get(moduloId);
    if (!consulta) return null;
    const { decisao, importar, inventario, anterior, autorizacao } = consulta;
    const comando = inventario ? 'integracao:importar-inventario-detalhado' : 'integracao:conferir-catalog-producao';
    const loja = [c.nomeExterno, c.loja.nome, c.marca?.nome, c.idCurto && 'iFood ' + c.idCurto, c.idExterno].filter(Boolean).join(' · ');
    return (
      <div className="space-y-2 text-[13px] text-suave">
        {autorizacao ? (
          <>
            <p>{inventario ? 'Importação detalhada de itens, preços e complementos autorizada até' : 'Uma consulta autorizada até'} {QUANDO.format(autorizacao.expiraEm)} (horário de Brasília). Execute uma vez no console privado do worker em /app.</p>
            <code className="block select-all break-all rounded-md bg-campo p-2 text-texto">
              {`sh -c '. ./scripts/exportar-segredos.sh && npm run ${comando} -- --parceiro ${parceiro.id} --autorizacao ${autorizacao.id}'`}
            </code>
          </>
        ) : anterior === 'pendente' ? (
          <p>A loja ou o acesso mudou. Revogue a autorização pendente antes de solicitar outra.</p>
        ) : anterior && <p>A autorização anterior foi {anterior === 'vencida' ? 'encerrada por prazo' : anterior}.</p>}
        {disponiveis.get(moduloId) && (
          <Link href={`${centralHref}/catalogo?modulo=${encodeURIComponent(moduloId)}`}
            className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>Revisar produtos e fichas técnicas</Link>
        )}
        <div className="flex flex-wrap gap-2">
          <FormDecisaoCatalog key={decisao.revisao} slug={parceiro.slug} pedido={decisao} loja={loja} />
          {importar && <FormDecisaoCatalog key={importar.revisao} slug={parceiro.slug} pedido={importar} loja={loja} />}
        </div>
      </div>
    );
  }
  const feito = ehCodigoFeito(searchParams.feito) ? FEITO[searchParams.feito] : null;
  const appsDoAmbiente = (c: { provedor: string; ambiente: string }) => apps.filter((a) => a.provedor === c.provedor && a.ambiente === c.ambiente);

  return (
    <div className="space-y-6">
      <TrilhaDaPagina itens={[{ rotulo: parceiro.nome }]} />
      <Voltar href="/rodolfo/integracoes">Voltar para Integrações</Voltar>
      <PageHeader icone="canais" cor={COR.parceiros} titulo={`Integrações · ${parceiro.nome}`} subtitulo="Nível 1 · lojas do iFood, módulos e liberação deste parceiro" />

      <AvisoDoFeito texto={feito} />
      {liberado && <nav aria-label="Conferências iFood" className="flex flex-wrap gap-x-6">
        <Link href={painelHref} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>Ver painel iFood por período</Link>
        <Link href={`/rodolfo/integracoes/${encodeURIComponent(parceiro.slug)}/financial${lojaDaConsulta ? `?loja=${encodeURIComponent(lojaDaConsulta)}` : ''}`} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>Conferir financeiro do iFood</Link>
        {parceiro.homologacaoDeIntegracao && (
          <>
            <Link href={`${centralHref}/review${consultaDaLoja}`} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>
              Consultar avaliações do iFood TEST
            </Link>
            {parceiro.status === 'ATIVO' && ctx.alcance.nivel === 'FLOWFOODS' &&
              <Link href={`${centralHref}/merchant${consultaDaLoja}`} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>
                Merchant · Disponibilidade e horários TEST
              </Link>}
            <Link href={`${centralHref}/shipping${consultaDaLoja}`} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>
              Cotação de entrega do iFood TEST
            </Link>
          </>
        )}
      </nav>}
      <PainelSituacaoAnalytics resultado={situacao} teste={parceiro.homologacaoDeIntegracao} base={centralHref} baseFaturamento={`/rodolfo/erp/${encodeURIComponent(parceiro.slug)}/faturamento`}
        formularioReleitura={podeEscrever ? pedido => <FormReleituraAnalytics slug={parceiro.slug} pedido={pedido} /> : undefined} />
      {!podeEscrever && (
        <Aviso tom="alerta" titulo="Só leitura">
          Parceiro {parceiro.status === 'SUSPENSO' ? 'suspenso' : 'em rascunho'}: para ligar lojas, mudar módulos ou a liberação, reative o parceiro em Parceiros Flow.
        </Aviso>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
        <div className="min-w-0 space-y-4">
          <Painel titulo="Lojas do iFood ligadas" acessorio={<Contagem>{ligadas.length}</Contagem>} semRespiro>
            {ligadas.length === 0 ? (
              <Vazio titulo="Nenhuma loja do iFood ligada.">
                {podeEscrever ? 'Ligue abaixo a loja do iFood à Loja do parceiro. Ligar não busca nada: os módulos é que dizem o que será lido.' : 'Com o parceiro reativado, a loja do iFood é ligada aqui.'}
              </Vazio>
            ) : (
              <ul className="divide-y divide-linha">
                {ligadas.map((c) => {
                  const usados = new Set(c.modulos.map((m) => m.modulo));
                  const doAmbiente = appsDoAmbiente(c);
                  const semOpcao =
                    doAmbiente.length === 0
                      ? `Nenhum app de ${c.ambiente === 'TEST' ? 'teste' : 'produção'} cadastrado. Cadastre o app em Integrações, no painel Cadastrar app.`
                      : 'Todos os módulos dos apps cadastrados já estão preparados nesta loja.';
                  const opcoes = doAmbiente
                    .flatMap((a) => a.modulos.filter((m) => !usados.has(m)).map((m) => ({ valor: `${a.id}|${m}`, rotulo: `${ROTULO_DO_MODULO[m]} · ${a.nome}` })));
                  return (
                    <li key={c.id} className="space-y-4 px-4 py-4 sm:px-5">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-texto">{c.nomeExterno}</span>
                          <Selo tom={c.ambiente === 'TEST' ? 'alerta' : 'neutro'}>{ROTULO_DO_AMBIENTE[c.ambiente]}</Selo>
                        </div>
                        <p className="text-[13px] text-suave">
                          Loja {c.loja.nome}
                          {c.marca ? ` · marca ${c.marca.nome}` : ''} · ligada por {c.criadoPorNome} em {QUANDO.format(c.criadoEm)}
                        </p>
                        <p className="break-all font-mono text-[12px] text-suave">
                          {c.idExterno}
                          {c.idCurto ? ` · ${c.idCurto}` : ''}
                        </p>
                      </div>

                      {c.modulos.length === 0 ? (
                        <p className="text-[13px] text-suave">Nenhum módulo preparado nesta loja.</p>
                      ) : (
                        <ul className="space-y-3">
                          {c.modulos.map((m) => {
                            const app = appPorId.get(m.appId);
                            const semHomologacao = c.ambiente === 'PRODUCAO' && app?.estadoHomologacao !== 'HOMOLOGADO';
                            const acoes = ACOES_NA_TELA.filter((a) => {
                              if (transicao(m.estado, a.acao, c.ambiente) === null) return false;
                              if (m.modulo === 'CATALOG' && (a.acao === 'ativar' || a.acao === 'retomar'
                                || (a.acao === 'autorizar' && semHomologacao))) return false;
                              // No teste a loja já vem autorizada: pedido de acesso não se aplica.
                              if (c.ambiente === 'TEST' && (a.acao === 'solicitar' || a.acao === 'cancelar-pedido')) return false;
                              if (semHomologacao && (a.acao === 'ativar' || a.acao === 'retomar')) return false;
                              // Em produção, depois de um "sem permissão" do iFood, o caminho é um novo pedido de acesso (quem confirma a volta é a verificação).
                              if (c.ambiente === 'PRODUCAO' && m.estado === 'ERRO_PERMISSAO' && a.acao === 'autorizar') return false;
                              return true;
                            });
                            return (
                              <li key={m.id} className="space-y-2 rounded-[9px] border border-linha p-3">
                                <div className="flex flex-wrap items-center gap-2 text-sm">
                                  <span className="font-medium text-texto">{ROTULO_DO_MODULO[m.modulo]}</span>
                                  <Selo tom={TOM_DO_ESTADO[m.estado]}>{ROTULO_DO_ESTADO[m.estado]}</Selo>
                                  <span className="text-[12px] text-suave">pelo app {app?.nome ?? 'desconhecido'}</span>
                                </div>
                                {m.ultimoErro && m.estado === 'ERRO_PERMISSAO' && <p className="text-[13px] text-erro">{m.ultimoErro}</p>}
                                {m.modulo === 'CATALOG' ? (
                                  <p className="text-[13px] text-suave">
                                    {semHomologacao ? 'Registre o parecer do app Catálogo antes de confirmar o acesso da loja.'
                                      : 'A consulta é manual. Registrar o acesso não consulta nem altera o cardápio.'}
                                  </p>
                                ) : semHomologacao && (m.estado === 'AUTORIZADO' || m.estado === 'PAUSADO') && (
                                  <p className="text-[13px] text-suave">
                                    Em produção, só ativa depois que o iFood homologar o app. Confira e registre o parecer em Apps no iFood, na Central de Integrações.
                                  </p>
                                )}
                                {podeEscrever && acoes.length > 0 && <FormAcoesDoModulo key={`${m.id}-${m.estado}`} slug={parceiro.slug} moduloId={m.id} acoes={acoes} catalogo={m.modulo === 'CATALOG'} />}
                                {m.modulo === 'CATALOG' && consultaCatalogo(m.id, c)}
                                {m.modulo === 'CATALOG' && m.estado === 'AUTORIZADO' && m._count?.autorizacoesCatalog === 0
                                  && ctx.alcance.nivel === 'FLOWFOODS' && podeEscrever && !cliente.somenteLeitura
                                  && ctx.bloqueio === null && parceiro.status === 'ATIVO' && !parceiro.homologacaoDeIntegracao
                                  && c.ambiente === 'PRODUCAO' && c.provedor === 'IFOOD' && app?.categoria === 'CATALOG'
                                  && app.ambiente === 'PRODUCAO' && app.provedor === 'IFOOD' && catalogos.filter(x => x.appId === app.id).length === 1
                                  && <FormEncerrarCatalog key={app.atualizadoEm.toISOString()} slug={parceiro.slug}
                                    pedido={{ moduloId: m.id, appId: app.id, versaoApp: app.atualizadoEm.toISOString() }}
                                    nome={app.nome} clientId={app.clientId} />}
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {podeEscrever && (
                        <div className="space-y-4 border-t border-linha pt-4">
                          <FormPrepararModulo slug={parceiro.slug} conexaoId={c.id} opcoes={opcoes} semOpcao={semOpcao} />
                          <FormDesligar slug={parceiro.slug} conexaoId={c.id} nome={c.nomeExterno} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Painel>

          {podeEscrever && (
            <Painel titulo="Ligar loja do iFood">
              {lojas.length === 0 ? (
                <p className="text-sm text-suave">Este parceiro ainda não tem loja cadastrada. Cadastre a loja no ERP dele antes de ligar.</p>
              ) : (
                <FormLigarLoja key={conexoes.length} slug={parceiro.slug} lojas={lojas} marcas={marcas} ambienteRotulo={ROTULO_DO_AMBIENTE[ambiente]} />
              )}
            </Painel>
          )}

          {desligadas.length > 0 && (
            <Painel titulo="Ligações desligadas" acessorio={<Contagem>{desligadas.length}</Contagem>}>
              <ul className="space-y-2 text-[13px] text-suave">
                {desligadas.map((c) => (
                  <li key={c.id}>
                    {c.nomeExterno} · loja {c.loja.nome} · {ROTULO_DO_AMBIENTE[c.ambiente]} · ligada em {QUANDO.format(c.criadoEm)}
                    {c.modulos.filter(m => m.modulo === 'CATALOG').map(m => (
                      <div key={m.id}>{consultaCatalogo(m.id, c)}</div>
                    ))}
                  </li>
                ))}
              </ul>
            </Painel>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <Painel titulo="Módulo Integração">
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Selo tom={liberado ? 'ok' : 'neutro'}>{liberado ? 'Liberado' : 'Bloqueado'}</Selo>
                {integracao?.mudadoEm && (
                  <span className="text-[12px] text-suave">
                    desde {QUANDO.format(integracao.mudadoEm)}
                    {integracao.mudadoPorNome ? `, por ${integracao.mudadoPorNome}` : ''}
                  </span>
                )}
              </div>
              <p className="text-[13px] text-suave">
                Liberado, o parceiro vê as integrações dele (com a permissão de cada pessoa) e a busca pode rodar nas lojas com módulo ativo. Bloqueado, nada roda e
                nada é apagado.
              </p>
              {podeEscrever && <FormLiberacao key={String(liberado)} slug={parceiro.slug} liberado={liberado} />}
            </div>
          </Painel>

          <Painel titulo="Parceiro de testes">
            <div className="space-y-3 text-sm">
              <Selo tom={parceiro.homologacaoDeIntegracao ? 'alerta' : 'neutro'}>{parceiro.homologacaoDeIntegracao ? 'Marcado: só ambiente de teste' : 'Não marcado: só produção'}</Selo>
              <p className="text-[13px] text-suave">
                A loja de teste do iFood só pode ser ligada num parceiro marcado, criado só para isso. Dado de teste nunca entra num restaurante de verdade. Com loja
                ligada, a marca não muda.
              </p>
              {podeEscrever && <FormHomologacao key={String(parceiro.homologacaoDeIntegracao)} slug={parceiro.slug} marcado={parceiro.homologacaoDeIntegracao} />}
            </div>
          </Painel>

          <HistoricoRecolhivel chave={parceiro.id} quantidade={historico.length} titulo="Histórico das integrações">
            {historico.length === 0 ? <p className="text-sm text-suave">Nada mudou ainda nas integrações deste parceiro.</p> : <ListaHistorico linhas={historico} compacta />}
          </HistoricoRecolhivel>
        </div>
      </div>
    </div>
  );
}
