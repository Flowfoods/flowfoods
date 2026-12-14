'use client';

import { useActionState, useState, type ChangeEvent } from 'react';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { cadastrarPoliticaReviewTest } from './actions';

export function FormPoliticaReviewTest({ slug, loja }: { slug: string; loja: { id: string; nome: string } }) {
  const [aviso, cadastrar, enviando] = useActionState(cadastrarPoliticaReviewTest.bind(null, slug, loja.id), '');
  const [campos, setCampos] = useState({ tom: '', assinatura: '', exemplos: '', restricoes: '', limiteEditorial: '', motivo: '' });

  function campo(nome: keyof typeof campos) {
    return {
      name: nome, value: campos[nome], className: CAMPO,
      onChange(evento: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
        const valor = evento.currentTarget.value;
        setCampos(anteriores => ({ ...anteriores, [nome]: valor }));
      },
    };
  }

  return <details className="min-w-0">
    <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-texto">Cadastrar política da loja</summary>
    <form action={cadastrar} aria-label="Primeira política editorial da loja" className="space-y-3">
      <p className="break-words">Esta política orienta os rascunhos internos de <strong>{loja.nome}</strong> em TEST.
        O cadastro não substitui uma política existente nem publica respostas no iFood.</p>
      <fieldset disabled={enviando} className="min-w-0 space-y-3">
        <Campo id="review-politica-tom" rotulo="Tom de voz">
          <textarea id="review-politica-tom" {...campo('tom')} required maxLength={2000} rows={3} />
        </Campo>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo id="review-politica-assinatura" rotulo="Assinatura (opcional)">
            <input id="review-politica-assinatura" {...campo('assinatura')} maxLength={2000} />
          </Campo>
          <Campo id="review-politica-limite" rotulo="Limite editorial em caracteres" ajuda="De 1 a 10.000 para a aprovação interna.">
            <input id="review-politica-limite" {...campo('limiteEditorial')} type="number" inputMode="numeric" required min={1} max={10000} step={1} />
          </Campo>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo id="review-politica-exemplos" rotulo="Exemplos de resposta (opcional)" ajuda="Até 20 exemplos, um por linha, sem dados pessoais.">
            <textarea id="review-politica-exemplos" {...campo('exemplos')} rows={3} />
          </Campo>
          <Campo id="review-politica-restricoes" rotulo="Restrições (opcional)" ajuda="Até 20 restrições, uma por linha.">
            <textarea id="review-politica-restricoes" {...campo('restricoes')} rows={3} />
          </Campo>
        </div>
        <Campo id="review-politica-motivo" rotulo="Motivo do cadastro">
          <textarea id="review-politica-motivo" {...campo('motivo')} required maxLength={2000} rows={2} />
        </Campo>
        <button type="submit" className={classeDeBotao('secundario')}>{enviando ? 'Cadastrando…' : 'Cadastrar política'}</button>
      </fieldset>
      {aviso && <p role="status" className="text-sm">{aviso}</p>}
    </form>
  </details>;
}
