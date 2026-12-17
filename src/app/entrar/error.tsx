'use client';

/**
 * Limite de erro da porta única: o cartão de entrar, a escolha do ambiente e o link de senha (ver `falhas.ts`). Fica
 * dentro do layout da entrada, então a marca, o fundo e o tema continuam; nada do servidor aparece. Sem ele, a falha subia
 * até a página genérica do Next, em inglês.
 *
 * - Sistema atualizado com a tela aberta: este envio não foi processado, e só recarregar a página inteira resolve (o
 *   identificador da ação vem no JavaScript antigo). O link de senha continua valendo, porque nada rodou.
 * - Qualquer outra falha: "Tentar de novo" busca a tela de novo no servidor. O formulário volta vazio: nada é guardado
 *   no navegador, e a senha nunca.
 *
 * O título recebe o foco ao aparecer, para quem usa leitor de tela ouvir o que aconteceu.
 */

import { useEffect, useRef } from 'react';
import { AJUDA_DE_ACESSO_ERP } from '@/lib/constants';
import {
  ehVersaoNova,
  FRASE_SEM_RESPOSTA_NA_ENTRADA,
  FRASE_VERSAO_NOVA_NO_CARTAO,
  TITULO_SEM_RESPOSTA,
  TITULO_VERSAO_NOVA,
} from './falhas';

const BOTAO =
  'min-h-[52px] w-full rounded-botao bg-acao px-4 py-3 text-[18px] font-semibold text-sobre-acao transition hover:bg-acao-hover';

export default function ErroDaEntrada({ error, retry }: { error: unknown; retry: () => void }) {
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titulo.current?.focus();
  }, []);
  const versaoNova = ehVersaoNova(error);
  return (
    <>
      <section aria-labelledby="entrada-erro-titulo" className="ff-entrada-cartao">
        <h1
          ref={titulo}
          id="entrada-erro-titulo"
          tabIndex={-1}
          className="font-display text-[28px] font-bold leading-[1.15] tracking-tight min-[400px]:text-[30px] sm:text-[34px]"
        >
          {versaoNova ? TITULO_VERSAO_NOVA : TITULO_SEM_RESPOSTA}
        </h1>
        <p className="mb-7 mt-2 text-[16px] leading-relaxed text-suave">
          {versaoNova ? FRASE_VERSAO_NOVA_NO_CARTAO : FRASE_SEM_RESPOSTA_NA_ENTRADA}
        </p>
        {versaoNova ? (
          <button type="button" onClick={() => window.location.reload()} className={BOTAO}>
            Recarregar a página
          </button>
        ) : (
          <button type="button" onClick={() => retry()} className={BOTAO}>
            Tentar de novo
          </button>
        )}
      </section>
      {/* Fora do cartão, direto sobre o vídeo, como na tela de entrar. */}
      <p className="ff-entrada-cena mt-8 text-center text-[16px] leading-relaxed text-suave">
        Precisa de ajuda?{' '}
        <a
          href={AJUDA_DE_ACESSO_ERP.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-acento underline-offset-4 hover:underline"
        >
          Fale com a FlowFoods<span className="sr-only"> pelo WhatsApp (abre em outra aba)</span>
        </a>
      </p>
    </>
  );
}
