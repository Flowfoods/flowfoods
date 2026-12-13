/**
 * FILTRO-POPUP (decisão 551) nas listas do Barney com um só filtro: Leads (situação), Inbox (intenção) e itens do Portal do
 * Cliente (situação do item). O filtro fica atrás do botão Filtro; fora dele ficam o que está valendo e, onde houver, a busca.
 * O formulário é GET para a mesma tela: o filtro continua na URL, como os links que substitui.
 */
import { CAMPO, ROTULO } from '../../ui/campos';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { RodapeDoFiltro } from '../../ui/filtros';

export interface OpcaoDeUmaEscolha {
  valor: string;
  rotulo: string;
}

export function FiltroDeUmaEscolha({
  id,
  acao,
  nome,
  rotulo,
  opcoes,
  valor,
  ocultos = {},
  limparHref,
}: {
  id: string;
  /** Para onde o GET vai (pode levar #âncora). */
  acao: string;
  nome: string;
  rotulo: string;
  /** A primeira é "todos", com valor vazio. */
  opcoes: OpcaoDeUmaEscolha[];
  /** O que está valendo ('' = todos). */
  valor: string;
  /** Critérios de fora do pop-up que o GET leva junto (a busca, por exemplo). */
  ocultos?: Record<string, string | undefined>;
  /** Para onde o Limpar leva: o mesmo lugar, sem este filtro e com o resto. Só aparece com filtro valendo. */
  limparHref: string;
}) {
  const atual = opcoes.find((o) => o.valor === valor) ?? opcoes[0]!;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
      <BotaoFiltro id={id}>
        <form action={acao}>
          {Object.entries(ocultos).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
          <div className="p-4">
            <label htmlFor={`${id}-${nome}`} className={ROTULO}>
              {rotulo}
            </label>
            <select id={`${id}-${nome}`} name={nome} defaultValue={atual.valor} className={`${CAMPO} pr-8 sm:!min-h-11`}>
              {opcoes.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.rotulo}
                </option>
              ))}
            </select>
          </div>
          <RodapeDoFiltro limparHref={atual.valor ? limparHref : undefined} />
        </form>
      </BotaoFiltro>
      <p className="min-w-0 text-[13px] text-suave [overflow-wrap:anywhere]">
        {rotulo}: {atual.rotulo}
      </p>
    </div>
  );
}
