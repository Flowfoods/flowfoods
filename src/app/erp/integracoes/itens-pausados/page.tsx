import { redirect } from 'next/navigation';
import { exigirParceiroDaSessao, exigirPermissaoNaPagina, visaoDaRequisicao } from '@/lib/erp/contexto';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { COR } from '@/lib/erp/modulos';
import { lerItensPausados } from '@/lib/integracoes/core/itens-pausados';
import { ItensPausados } from '@/components/erp/telas/integracoes/itens-pausados';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { Aviso } from '@/components/erp/ui/superficies';
import { Voltar } from '@/components/erp/telas/cadastro/partes';

export const dynamic = 'force-dynamic';

const data = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

export default async function PausasDoCardapio(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await exigirParceiroDaSessao();
  exigirPermissaoNaPagina(ctx, 'integracao.ver');
  exigirPermissaoNaPagina(ctx, 'fichas.ver');
  if (!await moduloLiberado(ctx.cliente, 'integracao')) redirect('/erp?sem-modulo=integracao');
  const filtro = (await props.searchParams) ?? {};
  const { visao } = await visaoDaRequisicao(ctx);
  const loja = visao.tipo === 'nenhuma' ? null : filtro.loja ?? (visao.tipo === 'loja' ? visao.lojaId : undefined);
  const { opcoes, selecionada, observadoEm, resumo } = await lerItensPausados(ctx, { loja, fonte: filtro.fonte });
  const rotulos = opcoes.map(o => o.loja + ' · ' + o.vitrine);
  const nomes = new Set<string>();
  const repetidos = new Set<string>();
  for (const rotulo of rotulos) {
    if (nomes.has(rotulo)) repetidos.add(rotulo);
    nomes.add(rotulo);
  }
  const vitrines = opcoes.map((o, i) => ({
    ...o, rotulo: repetidos.has(rotulos[i]) ? rotulos[i] + ' · Vitrine ' + (i + 1) : rotulos[i],
  }));
  const atual = vitrines.find(o => o.fonte === selecionada);
  const retorno = typeof filtro.loja === 'string' && opcoes.length ? '?loja=' + encodeURIComponent(filtro.loja) : '';

  return <div className="space-y-6">
    <Voltar href={'/erp/integracoes' + retorno}>Voltar para Integrações</Voltar>
    <PageHeader icone="canais" cor={COR.integracao} titulo="Itens pausados no iFood"
      subtitulo="Consulte o último cardápio importado. A situação pode ter mudado desde a leitura." />
    {opcoes.length === 0 ? <Aviso titulo="Nenhuma vitrine disponível neste acesso.">
      Confira a loja selecionada e a autorização do cardápio em Integrações.
    </Aviso> : <>
      {(opcoes.length > 1 || !atual) && <form method="get" className="flex flex-col gap-3 sm:flex-row sm:items-end">
        {retorno && <input type="hidden" name="loja" value={filtro.loja} />}
        <div className="min-w-0 flex-1">
          <Campo id="fonte" rotulo="Loja e vitrine">
            <select key={selecionada ?? ''} id="fonte" name="fonte" required className={CAMPO} defaultValue={selecionada ?? ''}>
              <option value="" disabled>Escolha uma vitrine</option>
              {vitrines.map(o => <option key={o.fonte} value={o.fonte}>{o.rotulo}</option>)}
            </select>
          </Campo>
        </div>
        <button type="submit" className={classeDeBotao('primario')}>Ver itens</button>
      </form>}
      {!atual ? <Aviso titulo={filtro.fonte === undefined ? 'Selecione uma vitrine para consultar.' : 'A vitrine selecionada está indisponível.'} />
        : <>
          <div className="break-words">
            <h2 className="font-semibold text-texto">{atual.rotulo}</h2>
            {observadoEm && <p className="text-sm text-suave">Leitura de <time dateTime={observadoEm.toISOString()}>{data.format(observadoEm)}</time> (Brasília)</p>}
          </div>
          {resumo && observadoEm
            ? <ItensPausados key={atual.fonte + observadoEm.toISOString()} resumo={resumo} />
            : <Aviso titulo="Leitura do cardápio indisponível.">Não há dados confirmados para informar as pausas desta vitrine.</Aviso>}
        </>}
    </>}
  </div>;
}
