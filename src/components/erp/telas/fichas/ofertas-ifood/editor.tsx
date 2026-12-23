'use client';

import { useRef, useState, useTransition, type FormEvent } from 'react';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { Dialogo } from '@/components/erp/ui/Dialogo';
import { MensagemDeResposta, type RespostaDeAcao } from '@/components/erp/ui/botoes';
import { classeDeBotao } from '@/components/erp/ui/estilos';

type Produto = { id: string; nome: string; fichaNome: string; daMarca: boolean; codigoCoincide: boolean };
type Salvar = (produtoId: string | null) => Promise<RespostaDeAcao>;

export function EditorDeVinculo({ oferta, produtos, atual, salvar }: {
  oferta: string; produtos: Produto[]; atual: string | null; salvar: Salvar;
}) {
  const [escolha, setEscolha] = useState<{ id: string | null; nome: string; salvar: Salvar } | null>(null);
  const botaoDeOrigem = useRef<HTMLElement>(null);
  const [resposta, setResposta] = useState<RespostaDeAcao | null>(null);
  const [pendente, iniciar] = useTransition();
  function selecionar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const id = new FormData(evento.currentTarget).get('produtoId');
    const p = produtos.find(item => item.id === id);
    if (p && !pendente) {
      botaoDeOrigem.current = (evento.nativeEvent as SubmitEvent).submitter;
      setEscolha({ id: p.id, nome: `${p.nome} · ${p.fichaNome}`, salvar });
    }
  }
  function confirmar() {
    if (!escolha) return;
    setEscolha(null);
    iniciar(async () => {
      try { setResposta(await escolha.salvar(escolha.id)); }
      catch { setResposta({ ok: false, mensagem: 'A resposta não chegou. Reabra a oferta e confira o vínculo antes de repetir.' }); }
    });
  }
  if (!atual && !produtos.length) return <MensagemDeResposta resposta={resposta} />;
  return <div className="space-y-3 border-t border-linha pt-4">
    <h3 className="font-semibold">Escolha do produto</h3>
    {produtos.length > 0 && <form onSubmit={selecionar} className="flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-1">
        <Campo rotulo="Produto interno e ficha" id="produto-da-oferta">
          <select className={CAMPO} id="produto-da-oferta" name="produtoId" required defaultValue="" disabled={pendente}>
            <option value="">Escolha um produto</option>
            {produtos.map(p => <option key={p.id} value={p.id}>{p.nome} · {p.fichaNome}
              {p.daMarca ? ' · mesma marca' : ''}{p.codigoCoincide ? ' · mesmo SKU' : ''}</option>)}
          </select>
        </Campo>
      </div>
      <button type="submit" disabled={pendente} className={classeDeBotao('primario')}>{atual ? 'Alterar vínculo' : 'Vincular produto'}</button>
    </form>}
    {atual && <button type="button" className={classeDeBotao('perigo')} disabled={pendente}
      onClick={(evento) => {
        botaoDeOrigem.current = evento.currentTarget;
        setEscolha({ id: null, nome: atual, salvar });
      }}>Remover vínculo</button>}
    {pendente && <p role="status">Salvando vínculo…</p>}
    <MensagemDeResposta resposta={resposta} />
    <Dialogo aberto={!!escolha} aoFechar={() => setEscolha(null)} voltarPara={botaoDeOrigem} focoNoTitulo sheet
      titulo={escolha?.id === null ? 'Remover vínculo da oferta?' : 'Vincular a este produto?'}>
      <div className="space-y-4 p-5">
        <p className="break-words"><strong>{oferta}</strong> {escolha?.id === null ? 'deixará de estar vinculada a' : 'ficará vinculada a'} <strong>{escolha?.nome}</strong>.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={classeDeBotao('secundario')} onClick={() => setEscolha(null)}>Cancelar</button>
          <button type="button" className={classeDeBotao('primario')} onClick={confirmar}>
            {escolha?.id === null ? 'Confirmar remoção' : 'Confirmar vínculo'}
          </button>
        </div>
      </div>
    </Dialogo>
  </div>;
}
