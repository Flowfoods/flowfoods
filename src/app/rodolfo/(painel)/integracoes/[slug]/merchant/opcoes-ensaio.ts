export const dias = new Map([
  ['MONDAY', 'Segunda'], ['TUESDAY', 'Terça'], ['WEDNESDAY', 'Quarta'], ['THURSDAY', 'Quinta'],
  ['FRIDAY', 'Sexta'], ['SATURDAY', 'Sábado'], ['SUNDAY', 'Domingo'],
]);

export type AcaoEnsaio = 'PAUSA' | 'GRADE' | 'RECUPERAR';

export function confirmacao(acao: AcaoEnsaio, dia: string | null, conflito: boolean) {
  return [acao, dia ?? '-', conflito ? 'COM-CONFLITO' : 'SEM-CONFLITO'].join('/');
}

export function lerPedido(dados: FormData) {
  const acoes = dados.getAll('acao');
  const diasEnviados = dados.getAll('dia');
  const conflitos = dados.getAll('conflito');
  const confirmacoes = dados.getAll('confirmado');
  const acao = acoes[0];
  if (acoes.length !== 1 || (acao !== 'PAUSA' && acao !== 'GRADE' && acao !== 'RECUPERAR')) return null;
  if (diasEnviados.length !== (acao === 'GRADE' ? 1 : 0)) return null;
  const dia = diasEnviados[0] ?? null;
  if (dia !== null && (typeof dia !== 'string' || !dias.has(dia))) return null;
  const conflito = conflitos.length > 0;
  if (conflito && (acao === 'RECUPERAR' || conflitos.length !== 1 || conflitos[0] !== acao)) return null;
  if (confirmacoes.length !== 1 || confirmacoes[0] !== confirmacao(acao, dia, conflito)) return null;
  return { acao, dia, conflito };
}
