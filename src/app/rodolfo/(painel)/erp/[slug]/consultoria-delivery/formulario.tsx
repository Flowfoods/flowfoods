'use client';

import { useActionState, useState } from 'react';
import { BotaoEnviar } from '@/components/erp/ui/botoes';
import { CAMPO, MARCAR, Resultado, ROTULO, type EstadoForm } from '@/components/erp/ui/campos';

type OpcoesDoRecorte = {
  opcoes: { id: string; lojaId: string; rotulo: string }[];
  atual: string | null;
  adicionais: string[];
};

function CamposDoRecorte({ opcoes, atual, adicionais, liberada }: OpcoesDoRecorte & { liberada: boolean }) {
  const [confirmado, confirmar] = useState(false);
  const [principal, escolher] = useState(opcoes.find(opcao => opcao.id === atual)?.id ?? '');
  // O resumo precisa refletir exatamente as caixas que serão enviadas, inclusive se uma origem saiu das opções.
  const [marcadas, marcar] = useState(() => adicionais.filter(id => opcoes.some(o => o.id === id && o.id !== atual)));
  const anteriores = atual ? [atual, ...adicionais] : [];
  const selecionadas = principal ? [principal, ...marcadas] : [];
  const entram = selecionadas.filter(id => !liberada || !anteriores.includes(id));
  const saem = anteriores.filter(id => !selecionadas.includes(id));
  const mudou = !!principal && (principal !== atual || entram.length > 0 || saem.length > 0);
  const rotulo = (id: string) => opcoes.find(o => o.id === id)?.rotulo ?? 'Origem indisponível';
  function atualizar(ids: string[]) {
    confirmar(false);
    marcar(ids);
  }
  const loja = opcoes.find(opcao => opcao.id === principal)?.lojaId;
  // Sem principal escolhida não há loja de referência: nenhuma marca adicional aparece.
  const adicionaisPossiveis = loja ? opcoes.filter(opcao => opcao.id !== principal) : [];
  const desta = adicionaisPossiveis.filter(opcao => opcao.lojaId === loja);
  const deOutras = adicionaisPossiveis.filter(opcao => opcao.lojaId !== loja);
  const caixa = (o: OpcoesDoRecorte['opcoes'][number]) => <label key={o.id} className="flex min-h-11 items-center gap-2 text-sm">
    <input className={MARCAR} type="checkbox" name="adicional" value={o.id} checked={marcadas.includes(o.id)}
      onChange={evento => atualizar(evento.target.checked ? [...marcadas, o.id] : marcadas.filter(id => id !== o.id))} />
    <span className="min-w-0 break-words">{o.rotulo}</span>
  </label>;
  return <>
      <div className="min-w-0 max-w-full">
        <p id="aviso-acesso-consultoria" className="mb-2 text-sm text-suave">
          Esta configuração define quais marcas o parceiro pode consultar. Para conferir os números, use os filtros do relatório.
        </p>
        <label htmlFor="consultoria-origem" className={ROTULO}>Loja e origem Analytics</label>
        {/* O WebKit pode incluir a largura da opção longa na rolagem da página mesmo com o campo já limitado. */}
        <select id="consultoria-origem" aria-describedby="aviso-acesso-consultoria" name="conexao" className={`${CAMPO} max-w-full [contain:paint]`} value={principal} required
          onChange={evento => { escolher(evento.target.value); atualizar([]); }}>
          <option value="">Escolha a origem do recorte</option>
          {opcoes.map(opcao => <option key={opcao.id} value={opcao.id}>{opcao.rotulo}</option>)}
        </select>
      </div>
      {desta.length > 0 && <fieldset className="min-w-0 space-y-1">
        <legend className={ROTULO}>Outras marcas desta loja</legend>
        {desta.map(caixa)}
      </fieldset>}
      {deOutras.length > 0 && <fieldset className="min-w-0 space-y-1" aria-describedby="consultoria-outras-lojas-ajuda">
        <legend className={ROTULO}>Marcas de outras lojas</legend>
        <p id="consultoria-outras-lojas-ajuda" className="text-[12px] text-suave">
          Cada loja do recorte abre separada na Consultoria, com as próprias marcas.
        </p>
        {deOutras.map(caixa)}
      </fieldset>}
      <div aria-live="polite" aria-atomic="true" data-resumo-acesso className="min-w-0 space-y-2 text-sm [overflow-wrap:anywhere]">
        {mudou && <>
          <p><strong>Principal após salvar</strong> · {rotulo(principal)}</p>
          {entram.length > 0 && <div><strong>Entram na prévia</strong>
            <ul className="list-disc pl-5">{entram.map(id => <li key={id}>{rotulo(id)}</li>)}</ul>
          </div>}
          {saem.length > 0 && <div className="text-erro"><strong>Saem da prévia</strong>
            <ul className="list-disc pl-5">{saem.map(id => <li key={id}>{rotulo(id)}</li>)}</ul>
          </div>}
        </>}
      </div>
      {mudou && <label className="flex min-h-11 items-center gap-2 text-sm">
        <input className={MARCAR} name="confirmarAcesso" type="checkbox" value="sim" required checked={confirmado}
          onChange={e => confirmar(e.target.checked)} />
        <span>Confirmo a alteração de acesso do parceiro</span>
      </label>}
      <BotaoEnviar disabled={!mudou || !confirmado}>{liberada ? 'Salvar acesso do parceiro' : 'Liberar prévia'}</BotaoEnviar>
  </>;
}

export function FormularioDoRecorte({ acao, liberada, versao, ...campos }: OpcoesDoRecorte & {
  acao: (anterior: EstadoForm, form: FormData) => Promise<EstadoForm>;
  liberada: boolean;
  versao: string;
}) {
  const [estado, enviar] = useActionState(acao, null);
  return <form action={enviar} className="space-y-3">
    <input type="hidden" name="versaoRecorte" value={versao} />
    <CamposDoRecorte key={JSON.stringify([versao, liberada, campos.opcoes])} liberada={liberada} {...campos} />
    <Resultado estado={estado} />
  </form>;
}
