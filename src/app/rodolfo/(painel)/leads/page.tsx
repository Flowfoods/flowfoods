/**
 * Leads — lista, filtros e importação.
 *
 * O filtro vem da URL (searchParams), não de estado no cliente: assim o Rodolfo
 * consegue mandar um link já filtrado para si mesmo e o botão "voltar" funciona.
 */

import Link from 'next/link';
import { prisma } from '@/lib/db';
import { Canal, LeadStatus, type Prisma } from '@prisma/client';
import { COR } from '@/lib/erp/modulos';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { BuscaEmFormulario, RodapeDoFiltro } from '@/components/erp/ui/filtros';
import { BotaoFiltro } from '@/components/erp/ui/filtro-popup';
import { CAMPO, ROTULO } from '@/components/erp/ui/campos';
import { Contagem, Metrica, Painel, Selo, Vazio } from '@/components/erp/ui/superficies';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { exigirNivel1 } from '@/lib/erp/contexto';
import { ROTULO_DO_CANAL, ROTULO_DO_LEAD, rotulo } from '@/lib/rodolfo/rotulos';
import { NA_LISTA_DE_VISITA } from '@/lib/rodolfo/visitas';

export const dynamic = 'force-dynamic';

const POR_PAGINA = 50;

const STATUS_TOM: Record<string, 'ok' | 'alerta' | 'erro' | 'neutro'> = {
  NOVO: 'neutro',
  EM_CADENCIA: 'alerta',
  RESPONDEU: 'ok',
  DIAGNOSTICO_AGENDADO: 'ok',
  CLIENTE: 'ok',
  OPT_OUT: 'erro',
  CONFLITO: 'erro',
  PERDIDO: 'neutro',
};

const FILTROS = [
  { chave: '', rotulo: 'Todos' },
  { chave: 'NOVO', rotulo: 'Novos' },
  { chave: 'EM_CADENCIA', rotulo: 'Em cadência' },
  { chave: 'RESPONDEU', rotulo: 'Responderam' },
  { chave: 'CONFLITO', rotulo: 'Conflito (Bibi)' },
  { chave: 'OPT_OUT', rotulo: 'Pediram para sair' },
];

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string | string[]; canal?: string }>;
}) {
  // O middleware já exige a sessão; a página confere de novo (o layout não substitui a checagem).
  await exigirNivel1();
  const lidos = await searchParams;
  const params = { ...lidos, q: typeof lidos.q === 'string' ? lidos.q : undefined };

  // Só valores conhecidos chegam ao banco: um status inventado na URL derrubava a página (o Prisma recusa o enum).
  const status = params.status && (Object.values(LeadStatus) as string[]).includes(params.status) ? (params.status as LeadStatus) : undefined;
  const canal = params.canal && (Object.values(Canal) as string[]).includes(params.canal) ? (params.canal as Canal) : undefined;
  const where: Prisma.LeadWhereInput = {};
  if (status) where.status = status;
  if (canal) where.canal = canal;
  if (params.q) {
    // O telefone só entra quando a busca tem dígitos: sem eles, o "contém vazio" casava com todo lead que tem telefone.
    const digitos = params.q.replace(/\D/g, '');
    where.OR = [
      { nome: { contains: params.q, mode: 'insensitive' } },
      { restaurante: { contains: params.q, mode: 'insensitive' } },
      { bairro: { contains: params.q, mode: 'insensitive' } },
      ...(digitos ? [{ telefoneNormalizado: { contains: digitos } }] : []),
    ];
  }

  const [leads, total, porStatus, visita] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: [{ tier: 'asc' }, { scoreBase: 'desc' }],
      take: POR_PAGINA,
      select: {
        id: true,
        nome: true,
        restaurante: true,
        bairro: true,
        categoria: true,
        tier: true,
        scoreBase: true,
        status: true,
        canal: true,
        nota: true,
        avaliacoes: true,
      },
    }),
    prisma.lead.count({ where }),
    prisma.lead.groupBy({ by: ['status'], _count: true }),
    // A régua da tela Visitas: o número do card é o que aparece ao abrir a lista.
    prisma.lead.count({ where: NA_LISTA_DE_VISITA }),
  ]);

  const conta = (s: string) => porStatus.find((p) => p.status === s)?._count ?? 0;

  // Preserva inclusive a situação de links antigos que não tinham atalho na lista.
  const opcoes = status && !FILTROS.some(f => f.chave === status)
    ? [...FILTROS, { chave: status, rotulo: rotulo(ROTULO_DO_LEAD, status) }]
    : FILTROS;
  const limpar = params.q ? '/rodolfo/leads?' + new URLSearchParams({ q: params.q }) : '/rodolfo/leads';
  const filtrosAtivos = [status && rotulo(ROTULO_DO_LEAD, status), canal && rotulo(ROTULO_DO_CANAL, canal)].filter(Boolean);
  const semBusca = new URLSearchParams();
  if (status) semBusca.set('status', status);
  if (canal) semBusca.set('canal', canal);

  return (
    <div className="space-y-6">
      <PageHeader
        icone="leads"
        cor={COR.comercial}
        titulo="Leads"
        subtitulo={`${total} resultado${total === 1 ? '' : 's'}${params.q ? ` para “${params.q}”` : ''}${filtrosAtivos.length ? ' · ' + filtrosAtivos.join(' · ') : ''}`}
        acao={
          <Link href="/rodolfo/leads/importar" className={classeDeBotao('primario')}>
            Importar leads
          </Link>
        }
      >
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <div className="min-w-[min(18rem,100%)] max-w-xl flex-1">
            <BuscaEmFormulario
              valor={params.q}
              placeholder="Nome, bairro ou telefone"
              rotulo="Buscar leads"
              ocultos={{ status, canal }}
            />
          </div>
          <BotaoFiltro id="leads-filtro" fecharAoMudar={JSON.stringify([status, canal, params.q])}>
            <form action="/rodolfo/leads" method="get">
              {params.q && <input type="hidden" name="q" value={params.q} />}
              <div className="grid min-w-0 gap-4 p-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <label htmlFor="leads-status" className={ROTULO}>Situação</label>
                  <select id="leads-status" name="status" defaultValue={status ?? ''} className={CAMPO + ' sm:!min-h-11'}>
                    {opcoes.map(f => <option key={f.chave} value={f.chave}>{f.rotulo}</option>)}
                  </select>
                </div>
                <div className="min-w-0">
                  <label htmlFor="leads-canal" className={ROTULO}>Canal</label>
                  <select id="leads-canal" name="canal" defaultValue={canal ?? ''} className={CAMPO + ' sm:!min-h-11'}>
                    <option value="">Todos</option>
                    {Object.values(Canal).map(c => <option key={c} value={c}>{rotulo(ROTULO_DO_CANAL, c)}</option>)}
                  </select>
                </div>
              </div>
              <RodapeDoFiltro limparHref={status || canal ? limpar : undefined} />
            </form>
          </BotaoFiltro>
        </div>
      </PageHeader>

      {/* Todos com a linha de apoio: os números ficam na mesma altura. Cada card abre a lista que conta (decisão 472). */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metrica rotulo="Novos" valor={conta('NOVO')} detalhe="ainda não contatados" href="/rodolfo/leads?status=NOVO" />
        <Metrica rotulo="Em cadência" valor={conta('EM_CADENCIA')} detalhe="em andamento" href="/rodolfo/leads?status=EM_CADENCIA" />
        <Metrica rotulo="Responderam" valor={conta('RESPONDEU')} detalhe="pelo WhatsApp" href="/rodolfo/leads?status=RESPONDEU" />
        <Metrica rotulo="Visita e Instagram" valor={visita} detalhe="fixo ou sem celular" href="/rodolfo/visitas" />
      </div>

      <Painel
        titulo="Lista"
        acessorio={<Contagem>{total > leads.length ? `${leads.length} de ${total}` : leads.length}</Contagem>}
        semRespiro
      >
        {leads.length === 0 ? (
          params.q || status || canal ? (
            <Vazio
              titulo={params.q ? `Nada para “${params.q}”.` : 'Nenhum lead nesta situação.'}
              acao={
                <Link href={params.q && semBusca.size ? '/rodolfo/leads?' + semBusca : '/rodolfo/leads'} className={`${LINK_DE_TEXTO} ff-toque`}>
                  {params.q ? 'Limpar a busca' : 'Ver todos os leads'}
                </Link>
              }
            />
          ) : (
            <Vazio
              titulo="Nenhum lead ainda."
              acao={
                <Link href="/rodolfo/leads/importar" className={classeDeBotao('secundario')}>
                  Importar leads
                </Link>
              }
            >
              Importe a planilha do ledsflowfoods para começar.
            </Vazio>
          )
        ) : (
          <ul>
            {leads.map((l) => (
              <li key={l.id} className="relative border-t border-linha first:border-t-0">
                <Link
                  href={`/rodolfo/leads/${l.id}`}
                  className="ff-transicao flex min-h-11 items-start justify-between gap-3 px-4 py-3 hover:bg-texto/[0.03] sm:px-5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{l.restaurante ?? l.nome}</p>
                    <p className="mt-0.5 truncate text-[12px] text-suave">
                      {[l.bairro, l.categoria].filter(Boolean).join(', ') || '—'}
                      {l.nota != null && `, nota ${l.nota.toFixed(1).replace('.', ',')}`}
                      {l.avaliacoes != null && ` (${l.avaliacoes})`}
                      {l.scoreBase != null && `, score ${l.scoreBase}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <Selo tom={STATUS_TOM[l.status] ?? 'neutro'}>{rotulo(ROTULO_DO_LEAD, l.status)}</Selo>
                    {l.tier && <span className="text-[12px] tabular-nums text-suave">{l.tier}</span>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {total > POR_PAGINA && (
          <p className="border-t border-linha px-4 py-3 text-center text-[12px] text-suave sm:px-5">
            Mostrando os {POR_PAGINA} primeiros por faixa (T1 a T3) e score. Refine a busca para ver o resto.
          </p>
        )}
      </Painel>

    </div>
  );
}
