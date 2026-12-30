import { z } from 'zod';
import { conferirHorariosMerchant, ErroContratoMerchantHorarios } from './merchant-horarios';
import { mesmaOrigemMerchantTest, origemMerchantTest } from './merchant-recibo-test';

const origem = origemMerchantTest.extend({ http: z.literal(200) });

// O leitor comum valida valores, mas descarta campos desconhecidos. Conferir também
// a resposta bruta antes de admitir que a grade possa ser reproduzida integralmente.
const formatoRestauravel = z.strictObject({
  storeId: z.guid(),
  shifts: z.array(z.strictObject({
    dayOfWeek: z.string(), start: z.string(), duration: z.number(),
    id: z.string().nullish(), createdAt: z.string().trim().min(1).nullish(),
    enabled: z.literal(true).optional(),
  })).min(1),
});
const dias = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const dia = 24 * 60 * 60;
type Turno = Omit<ReturnType<typeof conferirHorariosMerchant>['grupos'][number]['turnos'][number], 'id'>;

function semSobreposicao(turnos: Turno[]) {
  // Hora local, sem converter para o fuso do servidor. O próximo turno depois
  // do último é o primeiro da semana seguinte, inclusive para um turno único.
  const intervalos = turnos.map(t => {
    const [h, m, s] = t.inicioLocal.split(':').map(Number);
    const inicio = dias.indexOf(t.diaDaSemana) * dia + h * 3600 + m * 60 + s;
    return { inicio, fim: inicio + t.duracaoEmMinutos * 60 };
  }).sort((a, b) => a.inicio - b.inicio);
  return intervalos.every(({ fim }, i) => fim <= (intervalos[i + 1]?.inicio ?? intervalos[0].inicio + 7 * dia));
}

// Um HTTP 200 pode combinar horários válidos com erro de negócio ou com
// uma identidade conflitante. Verificar os dois níveis antes de projetar a tela.
function conferirMetadados(merchantId: string, parte: unknown) {
  const r = parte as Record<string, unknown>; // estrutura verificada por conferirHorariosMerchant
  for (const chave of ['storeId', 'merchantId', 'store_id', 'merchant_id']) {
    const valor = r[chave];
    if (chave in r && (typeof valor !== 'string' || valor.toLowerCase() !== merchantId)) {
      throw new ErroContratoMerchantHorarios('IDENTIDADE', 'O iFood retornou horários de uma loja diferente da solicitada.');
    }
  }
  if (['error', 'errorType', 'errors', 'errorCode', 'error_code', 'errorMessage', 'failure'].some(chave => chave in r) ||
      ('success' in r && r.success !== true) || ('ok' in r && r.ok !== true) ||
      ('hasError' in r && r.hasError !== false) ||
      (r.status != null && typeof r.status === 'object') ||
      (typeof r.status === 'string' && ['FAILED', 'FAILURE', 'ERROR', 'REJECTED'].includes(r.status.trim().toUpperCase()))) {
    throw new ErroContratoMerchantHorarios('ESQUEMA', 'A resposta de horários Merchant informa um erro.');
  }
}

export function resumirGradeMerchantTest(merchantId: string, resposta: unknown) {
  const leitura = conferirHorariosMerchant({ merchantId }, resposta);
  const grupos: unknown[] = Array.isArray(resposta) ? resposta : [resposta];
  for (const grupo of grupos) {
    conferirMetadados(leitura.merchantIdSolicitado, grupo);
    for (const turno of (grupo as { shifts: unknown[] }).shifts) conferirMetadados(leitura.merchantIdSolicitado, turno);
  }
  const turnos = leitura.grupos.flatMap(g => g.turnos.map(({ diaDaSemana, inicioLocal, duracaoEmMinutos, habilitado }) =>
    ({ diaDaSemana, inicioLocal, duracaoEmMinutos, habilitado })));
  const restauravel = grupos.length === 1 && formatoRestauravel.safeParse(grupos[0]).success && semSobreposicao(turnos);
  return { turnos, restauravel };
}

function capturar(merchantId: string, resposta: unknown) {
  const { turnos, restauravel } = resumirGradeMerchantTest(merchantId, resposta);
  if (!restauravel) throw new Error('A grade Merchant não permite restauração segura.');
  // Comparar o conjunto completo, inclusive o estado observado de cada turno.
  // IDs e datas de criação podem mudar quando o iFood recria os horários.
  const ordenados = [...turnos].sort((a, b) =>
    dias.indexOf(a.diaDaSemana) - dias.indexOf(b.diaDaSemana) || a.inicioLocal.localeCompare(b.inicioLocal));
  const assinatura = JSON.stringify(ordenados);
  const horarios = JSON.stringify(ordenados.map(t => [t.diaDaSemana, t.inicioLocal, t.duracaoEmMinutos]));
  const montar = () => ({
    storeId: merchantId,
    shifts: turnos.map(t => ({ dayOfWeek: t.diaDaSemana, start: t.inicioLocal, duration: t.duracaoEmMinutos })),
  });
  return { assinatura, horarios, montar };
}

/** Plano local, sem transporte. As duas grades representam leituras esperadas,
 * inclusive enabled quando presente. Cada preparação exige uma nova leitura. */
export function prepararGradeMerchantTest(alvo: unknown, original: unknown, prevista: unknown) {
  const validacao = origem.safeParse(alvo);
  if (!validacao.success) throw new Error('Origem Merchant TEST inválida.');
  const origemInicial = validacao.data;
  const { merchantId } = origemInicial;
  const antes = capturar(merchantId, original);
  const depois = capturar(merchantId, prevista);
  if (antes.horarios === depois.horarios) throw new Error('A grade proposta é igual à original.');

  function conferirLeitura(atual: unknown, resposta: unknown) {
    const leitura = origem.safeParse(atual);
    if (!leitura.success || !mesmaOrigemMerchantTest(leitura.data, origemInicial)) {
      throw new Error('A origem Merchant TEST mudou.');
    }
    const { assinatura } = capturar(merchantId, resposta);
    if (assinatura === antes.assinatura) return 'ORIGINAL';
    if (assinatura === depois.assinatura) return 'PROPOSTA';
    return 'DIVERGENTE';
  }
  return {
    conferirLeitura,
    prepararAlteracao(atual: unknown, resposta: unknown) {
      if (conferirLeitura(atual, resposta) !== 'ORIGINAL') throw new Error('A grade original não foi confirmada.');
      return depois.montar();
    },
    prepararRestauracao(atual: unknown, resposta: unknown) {
      if (conferirLeitura(atual, resposta) !== 'PROPOSTA') throw new Error('A grade de teste não foi confirmada.');
      return antes.montar();
    },
  };
}
