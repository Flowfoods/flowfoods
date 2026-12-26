import Link from 'next/link';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { DadosDaAvaliacao } from '@/components/erp/telas/integracoes/dados-avaliacao';
import { diaDaIntegracao, InstanteDaIntegracao } from '@/components/erp/telas/integracoes/data-da-situacao';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Painel, Selo, Vazio } from '@/components/erp/ui/superficies';
import { COR } from '@/lib/erp/modulos';
import type { lerHistoricoCasoReviewTest, listarHistoricoCasosReviewTest } from '@/lib/integracoes/core/historico-casos-review-test';
import { PoliticaEditorial } from './politica-editorial';

type Lista = NonNullable<Awaited<ReturnType<typeof listarHistoricoCasosReviewTest>>>;
type Registro = NonNullable<Awaited<ReturnType<typeof lerHistoricoCasoReviewTest>>>;
const LINK = `${LINK_DE_TEXTO} inline-flex min-h-11 items-center`;

function endereco(base: string, loja: string, filtros: Record<string, string>, depois?: string) {
  const params = new URLSearchParams({ loja, ...filtros });
  if (depois) params.set('depois', depois);
  return `${base}?${params}`;
}

function rotuloOrigem({ origem, exemplo }: Pick<Registro, 'origem' | 'exemplo'>) {
  return origem === 'IFOOD_TEST' ? 'Avaliação oficial TEST' : `Exemplo ${exemplo === 1 ? 'A' : 'B'} · demonstração`;
}

export function ListaDeCasos({ lista, base, central, lojaId, depois }: {
  lista: Lista; base: string; central: string; lojaId: string; depois?: string;
}) {
  return <div className="space-y-5">
    <Voltar href={endereco(central, lojaId, {})}>Voltar às avaliações da loja</Voltar>
    <PageHeader icone="crm-clube" cor={COR.clientes} titulo="Histórico de casos" subtitulo={`Voz do Cliente · ${lista.lojaNome}`} />
    <Painel titulo="Casos registrados" semRespiro>
      {lista.itens.length === 0 ? <Vazio titulo="Nenhum caso registrado nesta consulta." /> : (
        <ul className="divide-y divide-linha">
          {lista.itens.map(caso => <li key={caso.id} className="min-w-0 space-y-1 px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">{rotuloOrigem(caso)}</h3>
              <Selo>{caso.estadoRascunho === 'APROVADA' ? 'Revisão interna registrada' : 'Rascunho'} · versão {caso.revisao}</Selo>
            </div>
            <p className="break-words text-sm">Caso {caso.id.slice(0, 8)} · {caso.responsavel}</p>
            <p className="text-sm text-suave">Aberto em <InstanteDaIntegracao valor={caso.criadoEm.toISOString()} /></p>
            <Link href={endereco(base, lojaId, { caso: caso.id }, depois)} prefetch={false} className={LINK}>Abrir caso registrado</Link>
          </li>)}
        </ul>
      )}
      {(depois || lista.proximo) && <nav aria-label="Páginas do histórico de casos" className="flex flex-wrap gap-x-5 border-t border-linha px-4 sm:px-5">
        {depois && <Link href={endereco(base, lojaId, { historico: '1' })} prefetch={false} className={LINK}>Início do histórico</Link>}
        {lista.proximo && <Link href={endereco(base, lojaId, { historico: '1' }, lista.proximo)} prefetch={false} className={LINK}>Próxima página</Link>}
      </nav>}
    </Painel>
  </div>;
}

export function CasoRegistrado({ registro, base, lojaId, depois, envioDeTeste }: {
  registro: Registro; base: string; lojaId: string; depois?: string; envioDeTeste: boolean;
}) {
  const { rascunho, reciboDaAbertura, alvoAtual } = registro;
  const filtrosAtuais: Record<string, string> | null = alvoAtual && ('exemplo' in alvoAtual
    ? { exemplo: String(alvoAtual.exemplo) }
    : { recibo: alvoAtual.recibo, item: String(alvoAtual.item) });
  return <div className="space-y-5">
    <Voltar href={endereco(base, lojaId, { historico: '1' }, depois)}>Voltar ao histórico</Voltar>
    <PageHeader icone="crm-clube" cor={COR.clientes} titulo="Caso registrado" subtitulo={`Voz do Cliente · ${registro.lojaNome}`} />
    <Painel titulo="Caso de acompanhamento" acessorio={<Selo>Aberto</Selo>}>
      <p className="break-words text-sm">Caso {registro.id.slice(0, 8)} · Responsável pelo caso · {registro.responsavel}</p>
      <p className="mt-1 text-sm text-suave">Aberto em <InstanteDaIntegracao valor={registro.criadoEm.toISOString()} /></p>
    </Painel>
    <Painel titulo="Avaliação na abertura do caso" acessorio={<Selo>{rotuloOrigem(registro)}</Selo>}>
      {reciboDaAbertura && <p className="mb-3 text-sm text-suave">
        Recibo de {diaDaIntegracao(reciboDaAbertura.de)} a {diaDaIntegracao(reciboDaAbertura.ate)} ·
        concluído em <InstanteDaIntegracao valor={reciboDaAbertura.concluidoEm.toISOString()} /> (Brasília).
      </p>}
      <DadosDaAvaliacao item={registro.avaliacao} mostrarVersao envioDeTeste={envioDeTeste} />
    </Painel>
    <Painel titulo="Rascunho registrado" acessorio={<Selo>{rascunho.estado === 'APROVADA' ? 'Revisão interna registrada' : 'Rascunho'}</Selo>}>
      <p className="text-sm">Versão {rascunho.revisao} · Edição por {rascunho.editadoPor}</p>
      {rascunho.revisadoPor && <p className="text-sm">Revisão da versão por {rascunho.revisadoPor}</p>}
      <p className="my-3 whitespace-pre-wrap break-words text-sm">{rascunho.texto}</p>
      <PoliticaEditorial titulo="Política aplicada a este rascunho" politica={rascunho.politica} />
      <div><Link href={endereco(base, lojaId, { caso: registro.id, versoes: '1' }, depois)} prefetch={false}
        className={LINK}>Ver versões do rascunho</Link></div>
      {filtrosAtuais ? <Link href={endereco(base, lojaId, filtrosAtuais)} prefetch={false} className={LINK}>Abrir avaliação atual</Link>
        : <p className="mt-3 text-sm text-suave">A edição fica disponível quando a avaliação volta a aparecer no recibo atual da loja.</p>}
    </Painel>
  </div>;
}

export function VersoesDoRascunho({ registro, pagina, base, lojaId, depois, anteriores }: {
  registro: Registro; pagina: NonNullable<Registro['versoes']>; base: string; lojaId: string; depois?: string; anteriores: boolean;
}) {
  const filtros = { caso: registro.id, versoes: '1' };
  return <div className="space-y-5">
    <Voltar href={endereco(base, lojaId, { caso: registro.id }, depois)}>Voltar ao caso</Voltar>
    <PageHeader icone="crm-clube" cor={COR.clientes} titulo="Versões do rascunho" subtitulo={`Voz do Cliente · ${registro.lojaNome}`} />
    <section aria-label="Histórico de versões do rascunho">
      <Painel titulo={`Caso ${registro.id.slice(0, 8)} · ${rotuloOrigem(registro)}`} subtitulo="Datas e horários de Brasília" semRespiro>
        <ol className="divide-y divide-linha">
          {pagina.itens.map(versao => <li key={versao.revisao} className="min-w-0 px-4 py-3 text-sm sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">Versão {versao.revisao}</h3>
              <Selo tom={versao.aprovacao ? 'ok' : 'neutro'}>{versao.aprovacao ? 'Revisão interna registrada' : 'Rascunho'}</Selo>
            </div>
            <p className="mt-2 break-words text-suave">Edição por {versao.editadoPor} em <InstanteDaIntegracao valor={versao.criadoEm.toISOString()} /></p>
            {versao.aprovacao && <p className="break-words text-suave">Revisão por {versao.aprovacao.revisadoPor} em <InstanteDaIntegracao valor={versao.aprovacao.aprovadaEm.toISOString()} /></p>}
            <p className="my-3 whitespace-pre-wrap break-words">{versao.texto}</p>
            <PoliticaEditorial titulo="Política aplicada à versão" politica={versao.politica} />
          </li>)}
        </ol>
        {(anteriores || pagina.proximaAntesDe !== null) && <nav aria-label="Páginas de versões do rascunho" className="flex flex-wrap gap-x-5 border-t border-linha px-4 sm:px-5">
          {anteriores && <Link href={endereco(base, lojaId, filtros, depois)} prefetch={false} className={LINK}>Versões mais recentes</Link>}
          {pagina.proximaAntesDe !== null && <Link href={endereco(base, lojaId, { ...filtros, antesDe: String(pagina.proximaAntesDe) }, depois)}
            prefetch={false} className={LINK}>Versões anteriores</Link>}
        </nav>}
      </Painel>
    </section>
  </div>;
}
