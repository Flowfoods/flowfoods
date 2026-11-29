'use client';

import { useActionState, useRef, useState, type ReactNode } from 'react';
import { CAMPO, Campo, Resultado } from '@/components/erp/ui/campos';
import { BotaoEnviar } from '@/components/erp/ui/botoes';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { FormularioComAcao } from '@/components/erp/ui/formulario-com-acao';
import { UNIDADES, type Unidade } from '@/lib/erp/unidades';
import type { AcaoDoPedido } from './pedidos-executar';

type Opcao = { id: string; nome: string };

export function FormDoPedido({ acao, botao, children }: { acao: AcaoDoPedido; botao: string; children: ReactNode }) {
  const [estado, enviar] = useActionState(acao, null);
  return <FormularioComAcao action={enviar} className="space-y-4">
    {children}
    <BotaoEnviar>{botao}</BotaoEnviar>
    <Resultado estado={estado} />
  </FormularioComAcao>;
}

export function FormNovoPedido({ acao, chave, lojas, fornecedores, materiais, limite, lojaInicial }: {
  acao: AcaoDoPedido;
  chave: string;
  lojas: Opcao[];
  fornecedores: Opcao[];
  materiais: (Opcao & { unidade: Unidade })[];
  limite: number;
  lojaInicial?: string;
}) {
  const [linhas, setLinhas] = useState([1]);
  const proximaLinha = useRef(2);
  return <FormDoPedido acao={acao} botao="Registrar pedido">
    <input type="hidden" name="chave" value={chave} />
    <div className="grid gap-3 sm:grid-cols-2">
      <Campo id="pedido-loja" rotulo="Loja">
        <select id="pedido-loja" name="loja" defaultValue={lojaInicial ?? (lojas.length === 1 ? lojas[0].id : '')} className={CAMPO} required>
          <option value="">Escolha a loja</option>
          {lojas.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}
        </select>
      </Campo>
      <Campo id="pedido-fornecedor" rotulo="Fornecedor">
        <select id="pedido-fornecedor" name="fornecedor" className={CAMPO} required>
          <option value="">Escolha o fornecedor</option>
          {fornecedores.map(f => <option key={f.id} value={f.id}>{f.nome}</option>)}
        </select>
      </Campo>
    </div>
    {linhas.map((chaveLinha, posicao) => {
      const numero = posicao + 1;
      return <div key={chaveLinha} className="grid items-end gap-3 border-t border-linha pt-3 sm:grid-cols-[2fr_1fr_auto]">
        <Campo id={`insumo-${chaveLinha}`} rotulo={`Insumo ${numero}`}>
          <select id={`insumo-${chaveLinha}`} name="item" className={CAMPO} required>
            <option value="">Escolha o insumo</option>
            {materiais.map(i => <option key={i.id} value={i.id}>{i.nome} ({UNIDADES[i.unidade].sigla})</option>)}
          </select>
        </Campo>
        <Campo id={`pedido-q-${chaveLinha}`} rotulo={`Quantidade pedida ${numero}`}>
          <input id={`pedido-q-${chaveLinha}`} name="quantidade" className={CAMPO} inputMode="decimal" maxLength={18} required />
        </Campo>
        {linhas.length > 1 && <button type="button" className={classeDeBotao('fantasma')}
          onClick={() => setLinhas(linhas.filter(x => x !== chaveLinha))}>Remover item {numero}</button>}
      </div>;
    })}
    {linhas.length < limite && <div><button type="button" className={classeDeBotao('secundario')}
      onClick={() => { setLinhas([...linhas, proximaLinha.current]); proximaLinha.current += 1; }}>Adicionar insumo</button></div>}
  </FormDoPedido>;
}
