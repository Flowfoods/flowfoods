'use client';

import { FormularioComAcao } from '@/components/erp/ui/formulario-com-acao';

import { useEffect, useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { limparRascunhos } from '@/components/erp/telas/cadastro/rascunho';
import { CampoDeSenha } from '@/components/erp/ui/campo-senha';
import { acaoEntrar, type EstadoEntrar } from './actions';
import { EntrarComRosto } from './rosto';

const ROTULO = 'block text-[15px] font-semibold text-texto';
const CAMPO =
  'min-h-[52px] w-full rounded-campo border border-linha-forte bg-campo px-4 py-3 text-[16px] text-texto outline-none transition placeholder:text-suave focus:border-texto/50 aria-[invalid=true]:border-erro';

function Botao() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending || undefined}
      className="min-h-[52px] w-full rounded-botao bg-acao px-4 py-3 text-[18px] font-semibold text-sobre-acao transition hover:bg-acao-hover disabled:cursor-wait disabled:opacity-70"
    >
      {pending ? 'Entrando…' : 'Entrar'}
    </button>
  );
}

/**
 * Formulário da porta única. `retorno` é a página pedida antes de entrar (já validada no servidor; a action valida de
 * novo). "Manter conectado" vai no envio e decide se o cookie do ERP sobrevive ao fechar o navegador; o da
 * administração nunca sobrevive (decisão de 10/12/2026). Nada é guardado no navegador além dos cookies de sessão, e a
 * senha nunca.
 */
export function FormEntrar({
  aviso,
  avisoDeAtencao = false,
  rosto,
  retorno = '',
}: {
  aviso: string | null;
  /** O aviso pede uma ação da pessoa (ponto de atenção, não o verde de "deu certo"). */
  avisoDeAtencao?: boolean;
  rosto: boolean;
  retorno?: string;
}) {
  const [estado, enviar] = useActionState<EstadoEntrar, FormData>(acaoEntrar, null);
  // Depois de um erro (também no envio sem JS), a caixa volta como a pessoa deixou.
  const [manter, setManter] = useState(estado?.manter ?? false);
  // Quem chega à tela de entrar não herda o que a pessoa anterior deixou preenchido neste aparelho.
  useEffect(() => limparRascunhos(), []);
  return (
    <div>
      {aviso && !estado && (
        <p role="status" className="mb-5 flex items-start gap-2.5 text-[14px] text-texto">
          <span
            aria-hidden
            className={`mt-[7px] inline-block h-1.5 w-1.5 shrink-0 rounded-full ${avisoDeAtencao ? 'bg-atencao' : 'bg-ok'}`}
          />
          {aviso}
        </p>
      )}
      <FormularioComAcao action={enviar} noValidate>
        <input type="hidden" name="retorno" value={retorno} />
        <div className="space-y-6">
          <div className="space-y-2.5">
            <label htmlFor="email" className={ROTULO}>
              E-mail
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              inputMode="email"
              autoComplete="username webauthn"
              defaultValue={estado?.email ?? ''}
              key={estado?.vez ?? 0}
              placeholder="seu@email.com"
              className={CAMPO}
              aria-invalid={!!estado}
              aria-describedby={estado ? 'entrar-erro' : undefined}
            />
          </div>
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor="senha" className={ROTULO}>
                Senha
              </label>
              <a
                href="#esqueci-a-senha"
                className="-my-1 inline-block py-1 text-[15px] font-semibold text-acento underline-offset-4 hover:underline"
              >
                Esqueceu a senha?
              </a>
            </div>
            <CampoDeSenha
              id="senha"
              name="senha"
              required
              autoComplete="current-password"
              placeholder="Sua senha"
              className={CAMPO}
              aria-invalid={!!estado}
              aria-describedby={estado ? 'entrar-erro' : undefined}
            />
          </div>
        </div>
        {/* Alvo de 44 px na linha toda da caixa, como no print: a caixa a 12 px do campo e o botão logo abaixo. */}
        <label className="mt-3 flex min-h-11 w-fit cursor-pointer items-center gap-3 text-[15px] text-texto">
          <input
            type="checkbox"
            name="manter"
            value="1"
            checked={manter}
            onChange={(e) => setManter(e.target.checked)}
            className="h-5 w-5 shrink-0 cursor-pointer rounded-[5px] border-linha-forte accent-[rgb(var(--ff-acao))]"
          />
          Manter conectado
        </label>
        {estado && (
          <p id="entrar-erro" role="alert" className="mt-3 text-[14px] text-erro">
            {estado.erro}
          </p>
        )}
        <div className="mt-[18px]">
          <Botao />
        </div>
      </FormularioComAcao>
      {rosto && <EntrarComRosto manter={manter} retorno={retorno} className="mt-3" />}
    </div>
  );
}
