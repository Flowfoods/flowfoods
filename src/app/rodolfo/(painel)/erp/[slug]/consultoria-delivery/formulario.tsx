'use client';

import { useActionState, useState } from 'react';
import { BotaoEnviar } from '@/components/erp/ui/botoes';
import { CAMPO, MARCAR, Resultado, ROTULO, type EstadoForm } from '@/components/erp/ui/campos';

type OpcoesDoRecorte = {
  opcoes: { id: string; lojaId: string; rotulo: string }[];
  atual: string | null;
  adicionais: string[];
};

function CamposDoRecorte({ opcoes, atual, adicionais }: OpcoesDoRecorte) {
  const [principal, escolher] = useState(opcoes.find(opcao => opcao.id === atual)?.id ?? '');
  const [marcadas, marcar] = useState(adicionais);
  const loja = opcoes.find(opcao => opcao.id === principal)?.lojaId;
  const outras = opcoes.filter(opcao => opcao.lojaId === loja && opcao.id !== principal);
  const indisponiveis = adicionais.filter(id => !opcoes.some(opcao => opcao.id === id));
  return <>
      <div className="min-w-0 max-w-full">
        <label htmlFor="consultoria-origem" className={ROTULO}>Loja e origem Analytics</label>
        <select id="consultoria-origem" name="conexao" className={`${CAMPO} max-w-full`} value={principal} required
          onChange={evento => { escolher(evento.target.value); marcar([]); }}>
          <option value="">Escolha a origem do recorte</option>
          {opcoes.map(opcao => <option key={opcao.id} value={opcao.id}>{opcao.rotulo}</option>)}
        </select>
      </div>
      {outras.length > 0 && <fieldset className="space-y-1">
        <legend className={ROTULO}>Outras marcas da mesma loja</legend>
        {outras.map(o => <label key={o.id} className="flex min-h-11 items-center gap-2 text-sm">
          <input className={MARCAR} type="checkbox" name="adicional" value={o.id} checked={marcadas.includes(o.id)}
            onChange={evento => marcar(evento.target.checked ? [...marcadas, o.id] : marcadas.filter(id => id !== o.id))} />
          {o.rotulo}
        </label>)}
      </fieldset>}
      {indisponiveis.length > 0 && <p className="text-sm text-suave">
        Ao salvar, {indisponiveis.length} {indisponiveis.length === 1 ? 'origem indisponível sairá' : 'origens indisponíveis sairão'} do recorte.
      </p>}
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
    <CamposDoRecorte key={versao} {...campos} />
    <BotaoEnviar>{liberada ? 'Atualizar recorte' : 'Liberar prévia'}</BotaoEnviar>
    <Resultado estado={estado} />
  </form>;
}
