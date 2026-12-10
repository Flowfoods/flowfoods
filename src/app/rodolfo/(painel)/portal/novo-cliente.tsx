'use client';

import { FormularioComAcao } from '@/components/erp/ui/formulario-com-acao';

import { useState, useActionState } from 'react';

import { acaoCadastrarCliente } from './actions';
import type { Resposta } from '../actions';
import { BotaoEnviar, MensagemDeResposta } from '@/components/erp/ui/botoes';
import { AJUDA, CAMPO, MARCAR, ROTULO } from '@/components/erp/ui/campos';

const inicial: Resposta | null = null;

export function NovoCliente({ questionarios, padrao }: { questionarios: { chave: string; rotulo: string; marca: string | null }[]; padrao: string }) {
  const [estado, acao] = useActionState(acaoCadastrarCliente, inicial);
  const [escolhido, setEscolhido] = useState(padrao);
  const marca = questionarios.find((q) => q.chave === escolhido)?.marca ?? null;
  return (
    <FormularioComAcao action={acao} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="novo-nome" className={ROTULO}>
            Nome do cliente
          </label>
          <input id="novo-nome" name="nome" required minLength={2} maxLength={80} autoComplete="off" autoCapitalize="words" className={CAMPO} placeholder="Ex.: Hamburgueria do Bairro" />
          <p className={AJUDA}>Confira a grafia. O cliente verá esse nome no título do formulário.</p>
        </div>
        <div>
          <label htmlFor="novo-questionario" className={ROTULO}>
            Questionário
          </label>
          <select id="novo-questionario" name="questionario" required aria-describedby="ajuda-questionario" className={CAMPO} value={escolhido} onChange={(e) => setEscolhido(e.target.value)}>
            {questionarios.map((q) => (
              <option key={q.chave} value={q.chave}>
                {q.rotulo}
              </option>
            ))}
          </select>
          <p id="ajuda-questionario" className={AJUDA}>
            {marca ? `Modelo exclusivo do ${marca}.` : 'Modelo geral para novos clientes. Cada cliente recebe seu próprio link.'}
          </p>
        </div>
      </div>
      {marca && (
        // A chave refaz a caixa ao trocar de questionário: a confirmação de uma marca não vale para outra.
        <label key={escolhido} className="flex items-start gap-3 rounded-[7px] border border-linha bg-texto/[0.03] p-3">
          <input type="checkbox" name="confirmaMarca" required className={`${MARCAR} mt-0.5`} />
          <span className="text-sm">
            <span className="block font-semibold">Confirmo que este cliente é do {marca}</span>
            <span className="mt-0.5 block text-[13px] text-suave">As perguntas citam o {marca}: um cliente de outra marca leria o nome errado.</span>
          </span>
        </label>
      )}
      <BotaoEnviar pendente="Cadastrando…">Cadastrar e gerar o link</BotaoEnviar>
      <MensagemDeResposta resposta={estado} />
    </FormularioComAcao>
  );
}
