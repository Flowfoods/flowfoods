'use server';

import { revalidatePath } from 'next/cache';
import { exigirParceiro } from '@/lib/erp/contexto';
import { mudarLiberacao } from '@/lib/erp/liberacao';
import type { EstadoForm } from '@/components/erp/ui/campos';

function revalidarConsultoria(slug: string) {
  revalidatePath('/erp', 'layout');
  // B0.1: o menu do Barney marca "Não liberado" pelo que o layout leu; ele precisa ler de novo.
  revalidatePath('/rodolfo', 'layout');
  revalidatePath(`/rodolfo/erp/${encodeURIComponent(slug)}/consultoria-delivery`);
}

export async function acaoLiberarConsultoria(slug: string, anterior: EstadoForm, form: FormData): Promise<EstadoForm> {
  const { cliente, parceiro, sessao, podeEscrever, bloqueio } = await exigirParceiro(slug);
  const vez = (anterior?.vez ?? 0) + 1;
  if (!podeEscrever) return { ok: false, erros: { geral: bloqueio ?? 'Este parceiro está em modo de leitura.' }, vez };
  const selecao = form.getAll('conexao');
  if (selecao.length !== 1 || typeof selecao[0] !== 'string') {
    return { ok: false, erros: { geral: 'Escolha uma origem Analytics.' }, vez };
  }
  const adicionais = form.getAll('adicional');
  const versoes = form.getAll('versaoRecorte');
  const versao = versoes[0];
  if (versoes.length !== 1 || typeof versao !== 'string' || !versao ||
      !adicionais.every((id): id is string => typeof id === 'string' && id.length > 0)) {
    return { ok: false, erros: { geral: 'Recarregue a página e confira as marcas selecionadas.' }, vez };
  }
  const confirmacao = form.getAll('confirmarAcesso');
  if (confirmacao.length !== 1 || confirmacao[0] !== 'sim') {
    return { ok: false, erros: { geral: 'Confira as marcas e confirme a alteração de acesso do parceiro.' }, vez };
  }
  const r = await mudarLiberacao(cliente, 'consultoria-de-delivery', true, sessao.autorNome, {
    conexaoId: selecao[0], ambiente: parceiro.homologacaoDeIntegracao ? 'TEST' : 'PRODUCAO',
    versaoEsperada: versao, conexoesAdicionais: adicionais,
  });
  if (!r.ok) return { ok: false, erros: { geral: r.erro }, vez };
  if (r.mudou) revalidarConsultoria(parceiro.slug);
  return { ok: true, mensagem: 'Recorte da Consultoria liberado no parceiro.', vez };
}

export async function acaoPausarConsultoria(slug: string, versaoEsperada?: string) {
  const { cliente, parceiro, sessao, podeEscrever, bloqueio } = await exigirParceiro(slug);
  if (!podeEscrever) return { ok: false, mensagem: bloqueio ?? 'Este parceiro está em modo de leitura.' };
  if (!versaoEsperada) return { ok: false, mensagem: 'Recarregue a página antes de pausar a prévia.' };
  const r = await mudarLiberacao(cliente, 'consultoria-de-delivery', false, sessao.autorNome, { versaoEsperada });
  if (!r.ok) return { ok: false, mensagem: r.erro };
  if (r.mudou) revalidarConsultoria(parceiro.slug);
  return { ok: true, mensagem: 'Prévia da Consultoria pausada no parceiro.' };
}
