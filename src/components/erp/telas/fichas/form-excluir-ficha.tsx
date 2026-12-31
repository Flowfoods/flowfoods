'use client';

import { useActionState } from 'react';
import { FormularioComAcao } from '@/components/erp/ui/formulario-com-acao';
import type { PreviaExclusaoFicha } from '@/lib/erp/ficha-exclusao';
import { BotaoEnviar } from '../../ui/botoes';
import { CAMPO, ROTULO } from '../../ui/campos';
import { SalvandoAnunciado, useAcaoSegura } from '../cadastro/anuncio';
import type { AcaoDeCadastro, EstadoCadastro } from '../cadastro/estado';

export function FormExcluirFicha({ acao, previa, id, nome, de }: {
  acao: AcaoDeCadastro;
  previa: Extract<PreviaExclusaoFicha, { permitida: true }>;
  id: string;
  nome: string;
  de: string;
}) {
  const [estado, enviar, pendente] = useActionState<EstadoCadastro, FormData>(useAcaoSegura(acao), null);
  return (
    <FormularioComAcao action={enviar} className="space-y-4">
      <input type="hidden" name="fichaId" value={id} />
      <input type="hidden" name="produtoId" value={previa.produtoId ?? ''} />
      <input type="hidden" name="revisao" value={previa.revisao} />
      <input type="hidden" name="de" value={de} />
      <div id="excluir-efeito" className="space-y-2 break-words text-sm text-texto">
        <p>Você vai apagar a ficha <strong>{nome}</strong>, a receita e as fotos vinculadas apenas a ela. O histórico será preservado.</p>
        <p className="break-all text-xs text-suave">ID da ficha · {id}</p>
        {previa.produtoId && (
          <>
            <p>O produto de venda criado ao salvar o preço desta ficha também será apagado, com os preços cadastrados em {previa.canais === 1 ? '1 canal' : previa.canais + ' canais'}.</p>
            <p className="break-all text-xs text-suave">ID do produto de venda · {previa.produtoId}</p>
          </>
        )}
      </div>
      <div>
        <label htmlFor="excluir-nome" className={ROTULO}>Digite o nome exato da ficha para confirmar</label>
        <input name="nome" id="excluir-nome" className={CAMPO} autoComplete="off" autoCapitalize="none"
          required maxLength={120} aria-describedby="excluir-efeito" />
      </div>
      <div>
        <label htmlFor="excluir-motivo" className={ROTULO}>Motivo (opcional)</label>
        <input name="motivo" id="excluir-motivo" className={CAMPO} maxLength={200} autoComplete="off" />
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-texto">
        <input type="checkbox" name="confirmo" value="sim" required className="h-5 w-5 shrink-0" />
        <span>Confirmo a exclusão definitiva {previa.produtoId ? 'da ficha e do produto de venda indicados' : 'desta ficha'}.</span>
      </label>
      <SalvandoAnunciado texto="Excluindo ficha…" />
      {estado?.erros.geral && <p role="alert" className="text-sm text-erro">
        {estado.incerto ? 'A exclusão não foi confirmada. Confira a lista antes de repetir.' : estado.erros.geral}
      </p>}
      <BotaoEnviar variante="perigo" className="w-full" pendente="Excluindo…"
        disabled={pendente || !!estado?.conflito || !!estado?.incerto || !!estado?.versaoNova}>
        Excluir definitivamente
      </BotaoEnviar>
    </FormularioComAcao>
  );
}
