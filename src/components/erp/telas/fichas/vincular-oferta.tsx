'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { RevisaoDaGrade, SalvarNaGrade } from '@/lib/erp/oferta-ficha-integrada';
import type { LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import { CAMPO } from '../../ui/campos';
import { classeDeBotao } from '../../ui/estilos';

export type ControlesDaGrade = { revisao?: RevisaoDaGrade | null; salvar?: SalvarNaGrade };

export function VincularOferta({ linha, revisao, salvar }: ControlesDaGrade & { linha: LinhaGrade }) {
  const [modo, escolher] = useState<'CRIAR' | 'VINCULAR' | 'REMOVER' | null>(null);
  const [id, selecionar] = useState('');
  const [nome, editar] = useState(linha.nome);
  const [mensagem, avisar] = useState('');
  const [ocupado, iniciar] = useTransition();
  const router = useRouter();
  const alvo = revisao?.decisoes.find(d => d.oferta === linha.chave);
  if (!salvar || !revisao) return null;
  if (!alvo) return <p className="text-sm text-suave">A edição do vínculo está indisponível para esta oferta.</p>;
  const candidata = modo === 'VINCULAR' ? revisao.candidatas.find(f => f.id === id) : undefined;
  function mudar(proximo: typeof modo, mensagem = '') {
    selecionar('');
    editar(linha.nome);
    avisar(mensagem);
    escolher(proximo);
  }
  const interno = modo === 'CRIAR' ? nome : candidata?.nome;
  const justificar = modo === 'REMOVER' || !!interno && interno !== linha.nome;
  return <div className="grid w-full min-w-0 gap-3 text-left text-sm">
    {alvo.incompleta && <p>Ficha incompleta. Complete a receita para calcular o custo.</p>}
    {alvo.revisar && <p>A ficha ou a oferta mudou. Confira a equivalência antes de renovar o vínculo.</p>}
    {!modo ? <div className="flex flex-wrap justify-center gap-2">
      {!linha.ficha && !alvo.revisar && <button type="button" className={classeDeBotao('primario')}
        onClick={() => mudar('CRIAR')}>Criar ficha</button>}
      {!!revisao.candidatas.length && <button type="button" className={classeDeBotao('secundario')}
        onClick={() => mudar('VINCULAR')}>{linha.ficha ? 'Trocar ficha' : 'Vincular ficha'}</button>}
      {(linha.ficha || alvo.revisar) && <button type="button" className={classeDeBotao('secundario')}
        onClick={() => mudar('REMOVER')}>Desvincular</button>}
    </div> : <form className="grid min-w-0 gap-3" onSubmit={e => {
      e.preventDefault();
      if (ocupado) return;
      const dados = new FormData(e.currentTarget);
      const gramas = String(dados.get('gramas') ?? '').trim().replace(',', '.');
      const porcaoMg = Math.round(Number(gramas) * 1000);
      if (modo !== 'REMOVER' && (!/^\d{1,7}(?:\.\d{1,3})?$/.test(gramas) || porcaoMg < 1 || porcaoMg > 2147483647)) {
        avisar('Informe a porção em gramas, com até três casas decimais.'); return;
      }
      const pedido = {
        acao: modo, chave: alvo.chave, versao: alvo.versao, revisao: revisao.revisao,
        ...(justificar && { motivo: dados.get('motivo') }),
        ...(modo !== 'REMOVER' && { porcaoMg, composicao: dados.get('composicao'), equivalenciaConferida: dados.has('confirma') }),
        ...(modo === 'CRIAR' && { nomeInterno: nome }),
        ...(modo === 'VINCULAR' && { fichaId: id, fichaRevisao: candidata?.fichaRevisao }),
      };
      avisar('');
      iniciar(async () => {
        try {
          const r = await salvar(revisao.vitrine, pedido);
          if (r.ok) { mudar(null, r.mensagem); router.refresh(); }
          else avisar(r.mensagem);
        } catch { avisar('Não foi possível confirmar a gravação. Recarregue antes de tentar de novo.'); }
      });
    }}>
      <fieldset disabled={ocupado} className="grid min-w-0 gap-3">
        <legend className="pb-2 font-semibold">{modo === 'CRIAR' ? 'Criar ficha incompleta' :
          modo === 'VINCULAR' ? 'Vincular uma ficha existente' : 'Desvincular e manter a ficha e o histórico'}</legend>
        {modo === 'CRIAR' && <label>Nome interno<input className={CAMPO} required maxLength={120}
          value={nome} onChange={e => editar(e.target.value)}/></label>}
        {modo === 'VINCULAR' && <label>Ficha técnica<select className={CAMPO} required value={id}
          onChange={e => selecionar(e.target.value)}><option value="">Escolha uma ficha</option>
          {revisao.candidatas.map(f => <option key={f.id} value={f.id}>{f.nome}{f.incompleta ? ' · incompleta' : ''}</option>)}
        </select></label>}
        {modo !== 'REMOVER' && <div className="grid min-w-0 gap-3" key={id}>
          <p>O ERP guarda os dados comerciais da oferta separadamente da receita, da foto manual e do preço interno.</p>
          {modo === 'CRIAR' && linha.descricao && linha.descricao.length > 280 &&
            <p>A descrição excede o limite de 280 caracteres da ficha. O texto completo fica na oferta e a nova ficha fica sem descrição.</p>}
          <label>Porção (g)<input className={CAMPO} name="gramas" required inputMode="decimal"
            defaultValue={candidata?.porcaoMg ? candidata.porcaoMg / 1000 : ''} /></label>
          <label>Composição da porção<input className={CAMPO} name="composicao" required maxLength={250}
            defaultValue={candidata?.composicao ?? ''}/></label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" required name="confirma"/>
            Conferi a composição e a gramatura desta oferta.</label>
        </div>}
        {justificar && <label key={'motivo-' + id}>{modo === 'REMOVER' ? 'Motivo do desvínculo' : 'Por que manter nomes diferentes?'}
          <input className={CAMPO} name="motivo" required maxLength={250}/></label>}
        <div className="flex flex-wrap gap-2">
          <button className={classeDeBotao('secundario')} type="button" onClick={() => mudar(null)}>Cancelar</button>
          <button className={classeDeBotao('primario')} type="submit">{ocupado ? 'Salvando…' : 'Confirmar no ERP'}</button>
        </div>
      </fieldset>
    </form>}
    <div role="status">{mensagem}</div>
  </div>;
}
