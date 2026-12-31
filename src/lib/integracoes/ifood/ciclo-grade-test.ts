import { z } from 'zod';
import { diaCiclo, passosCiclo, type ContextoCiclo, type DesfechoCiclo } from './ciclo-merchant-tipos';
import { prepararGradeMerchantTest, resumirGradeMerchantTest } from './merchant-grade-test';
import { resumirPausasMerchantTest } from './merchant-pausas-test';
import { uuidMerchant } from './merchant-recibo-test';

const turno = z.strictObject({
  dayOfWeek: diaCiclo, start: z.iso.time({ precision: 0 }), duration: z.int().min(1).max(1440),
  enabled: z.literal(true).optional(),
});
const grade = z.strictObject({ storeId: uuidMerchant, shifts: z.array(turno).min(7).max(100) });
const copia = z.strictObject({ tipo: z.literal('GRADE'), dia: diaCiclo, original: grade });
type Grade = z.infer<typeof grade>;
type Dia = z.infer<typeof diaCiclo>;
const caminho = '/opening-hours';
const pronto: DesfechoCiclo = { situacao: 'CONFERIDO', motivo: null };
const pendente: DesfechoCiclo = { situacao: 'RECUPERAR', motivo: 'grade-pendente' };
const divergente: DesfechoCiclo = { situacao: 'RECUPERAR', motivo: 'grade-divergente' };
const falha = (motivo: string): DesfechoCiclo => ({ situacao: 'FALHOU', motivo });

// O GET pode conter IDs e datas recriados pelo PUT. Guardar todos os turnos graváveis
// e a indicação de habilitação, nunca depender do resumo enviado ao navegador.
function capturar(id: string, dados: unknown): Grade {
  const { turnos, restauravel } = resumirGradeMerchantTest(id, dados);
  if (!restauravel) throw new Error('Grade não restaurável.');
  const original = grade.parse({ storeId: id, shifts: turnos.map(t => ({
    dayOfWeek: t.diaDaSemana, start: t.inicioLocal, duration: t.duracaoEmMinutos,
    ...(t.habilitado === true ? { enabled: true } : {}),
  })) });
  if (new Set(original.shifts.map(t => t.dayOfWeek)).size !== 7) throw new Error('Semana incompleta.');
  return original;
}

function montar(original: Grade, dia: Dia, conflito = false): Grade {
  const demais = original.shifts.filter(t => t.dayOfWeek !== dia);
  return { storeId: original.storeId, shifts: [
    ...demais,
    { dayOfWeek: dia, start: '09:00:00', duration: 180 },
    { dayOfWeek: dia, start: conflito ? '11:45:00' : '13:00:00', duration: 300 },
  ] };
}

// Uma tentativa negativa aceita indevidamente pode deixar turnos sobrepostos.
// Só admitir essa exceção na recuperação da nossa proposta exata, nunca no backup.
function assinatura(g: Grade) {
  return JSON.stringify(g.shifts.map(t => [t.dayOfWeek, t.start, t.duration]).sort());
}

// O banco arquiva os passos da tentativa anterior ao abrir a recuperação.
// Dois GET iguais ainda podem vir do cache. Confira a semana inteira do PUT
// registrado, inclusive quando esta já é a segunda tentativa de recuperação.
function semanaEsperada(historico: unknown, original: Grade, proposta: Grade, negativa: Grade | null) {
  const tentativas = z.array(z.object({ passos: passosCiclo.min(1) })).safeParse(historico);
  if (!tentativas.success) return null;
  let esperada: 'ORIGINAL' | 'PROPOSTA' | 'NEGATIVA' | null = null;
  for (const { passos } of tentativas.data) {
    for (const p of passos) {
      if (p.metodo === 'GET') continue;
      if (p.rota !== 'HORARIOS' || p.metodo !== 'PUT' || !p.turnos?.length || p.quantidade !== p.turnos.length) return null;
      const semana = assinatura({ storeId: original.storeId, shifts: p.turnos.map(t => ({
        dayOfWeek: t.diaDaSemana, start: t.inicioLocal, duration: t.duracaoEmMinutos,
      })) });
      if (p.conflito) {
        if (!negativa || esperada !== 'PROPOSTA' || semana !== assinatura(negativa)) return null;
        if (p.http !== 400) esperada = 'NEGATIVA';
      } else if (!esperada && semana === assinatura(proposta)) {
        if (p.http !== null && p.http >= 400 && p.http < 500) return null;
        esperada = 'PROPOSTA';
      } else if (esperada && esperada !== 'ORIGINAL' && semana === assinatura(original) && p.http === 201) {
        esperada = 'ORIGINAL';
      } else return null;
    }
  }
  return esperada;
}

function reconhecer(id: string, valor: unknown, original: Grade, proposta: Grade, negativa: Grade | null) {
  const recebida = z.strictObject({ storeId: uuidMerchant, shifts: z.array(turno.extend({
    id: z.string().trim().min(1).nullish(), createdAt: z.string().trim().min(1).nullish(),
  })) }).parse(Array.isArray(valor) && valor.length === 1 ? valor[0] : valor);
  if (recebida.storeId !== id) throw new Error('Loja divergente.');
  const atual = assinatura(recebida);
  if (atual === assinatura(original)) {
    // A restauração também precisa preservar o estado conhecido dos turnos.
    const lida = capturar(id, valor);
    return original.shifts.every(t => lida.shifts.some(u => t.dayOfWeek === u.dayOfWeek &&
      t.start === u.start && t.enabled === u.enabled)) ? 'ORIGINAL' : 'DIVERGENTE';
  }
  if (atual === assinatura(proposta)) return 'PROPOSTA';
  return negativa && atual === assinatura(negativa) ? 'NEGATIVA' : 'DIVERGENTE';
}

function corpo(g: Grade) {
  return { storeId: g.storeId, shifts: g.shifts.map(({ dayOfWeek, start, duration }) => ({ dayOfWeek, start, duration })) };
}

export async function executarCicloGrade(c: ContextoCiclo): Promise<DesfechoCiclo> {
  const id = c.origem.merchantId;
  const recuperacao = c.backup != null;
  let protegido = recuperacao;
  const ler = async () => {
    const r = await c.chamar('GET', caminho);
    if (!r.ok || r.http !== 200) throw new Error('Sem leitura.');
    return r.dados;
  };
  const semPausas = async () => {
    const r = await c.chamar('GET', '/interruptions');
    return r.ok && r.http === 200 && !resumirPausasMerchantTest(id, r.dados).pausas.length;
  };
  try {
    const dia = diaCiclo.parse(c.dia);
    if (!recuperacao && !await semPausas()) return falha('pausas-existentes');
    const b = copia.parse(recuperacao ? c.backup : { tipo: 'GRADE', dia, original: capturar(id, await ler()) });
    if (b.dia !== dia || b.original.storeId !== id) return divergente;
    const original = capturar(id, b.original);
    const proposta = grade.parse(montar(original, dia));
    const negativa = c.conflito ? grade.parse(montar(original, dia, true)) : null;
    const alvo = { ...c.origem, http: 200 };
    const plano = prepararGradeMerchantTest(alvo, original, corpo(proposta));
    const estado = (dados: unknown) => reconhecer(id, dados, original, proposta, negativa);
    // O iFood pode servir a semana anterior logo após o 201. Cada tentativa passa
    // pela mesma verificação de posse e prazo. Aguarde só a semana já reconhecida.
    // O ciclo novo faz até 21 + 3 × 4 + 1 chamadas Merchant e 91 s de espera.
    // Recuperações não repetem os dois primeiros PUT e têm orçamento próprio.
    const aguardar = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
    const confirmar = async () => {
      await aguardar(1_000);
      return estado(await ler());
    };
    const reler = async (anterior: 'ORIGINAL' | 'PROPOSTA' | 'NEGATIVA', aceito: boolean) => {
      let dados = await ler();
      if (aceito) {
        for (const ms of [2_000, 4_000, 8_000, 16_000]) {
          if (estado(dados) !== anterior) break;
          await aguardar(ms);
          dados = await ler();
        }
      }
      return dados;
    };
    const aceitou = (r: Awaited<ReturnType<typeof c.chamar>>, esperado: string) => {
      try { return r.ok && r.http === 201 && estado(r.dados) === esperado; }
      catch { return false; }
    };

    let motivo: string | null = null;
    let negativaIncerta = false;
    let negativaAceita = false;
    if (!recuperacao) {
      // A cópia só é armada para uma alteração que está prestes a ser enviada.
      const fresco = await ler();
      if (estado(fresco) !== 'ORIGINAL') return falha('grade-divergente');
      const alteracao = plano.prepararAlteracao(alvo, fresco);
      await c.salvar(b);
      protegido = true;
      const r = await c.chamar('PUT', caminho, alteracao);
      const apos = estado(await reler('ORIGINAL', r.ok && r.http === 201));
      if (apos === 'ORIGINAL') {
        // Um timeout ou êxito sem reflexo imediato pode esconder uma escrita tardia.
        return r.http !== null && [400, 403, 404, 422].includes(r.http) ? falha('grade-inconclusiva') : pendente;
      }
      if (apos !== 'PROPOSTA') return divergente;
      if (r.http !== null && [400, 403, 404, 422, 429].includes(r.http)) return divergente;
      if (!aceitou(r, 'PROPOSTA')) motivo = 'grade-inconclusiva';
      if (!motivo && negativa) {
        const conflito = await c.chamar('PUT', caminho, corpo(negativa), true);
        negativaAceita = conflito.ok && conflito.http === 201;
        negativaIncerta = conflito.http === null || conflito.http < 400 || conflito.http >= 500;
        if (conflito.http !== 400 || !conflito.sobreposicao) motivo = 'conflito-grade-inconclusivo';
      }
    }

    const lida = await reler('PROPOSTA', negativaAceita);
    const atual = estado(lida);
    if (negativaIncerta && atual !== 'NEGATIVA') return pendente;
    if (atual === 'DIVERGENTE') return divergente;
    // Após observar a proposta, um original reaparecendo antes do PUT de
    // restauração pode ser uma resposta antiga. Preserve a cópia e a trava.
    if (recuperacao) {
      const segunda = await confirmar();
      if (segunda === 'DIVERGENTE') return divergente;
      if (segunda !== atual || atual !== semanaEsperada(c.historicoGrade, original, proposta, negativa)) return pendente;
    }
    if (atual === 'ORIGINAL') return recuperacao ? pronto : pendente;
    if (atual === 'NEGATIVA' && !recuperacao && !negativaIncerta) return divergente;
    if (atual === 'NEGATIVA') motivo = 'conflito-grade-inconclusivo';
    // O PUT não traz condição por versão. Só desfazer uma semana reconhecida inteira.
    // Eliminar apenas os metadados regenerados. A semana lida precisa bater por inteiro.
    const restauracao = atual === 'NEGATIVA'
      ? corpo(original)
      : plano.prepararRestauracao(alvo, corpo(capturar(id, lida)));
    const retorno = await c.chamar('PUT', caminho, restauracao);
    const final = estado(await reler(atual, retorno.ok && retorno.http === 201));
    if (final !== 'ORIGINAL') return final === 'DIVERGENTE' ? divergente : pendente;
    const confirmado = await confirmar();
    if (confirmado !== 'ORIGINAL') return confirmado === 'DIVERGENTE' ? divergente : pendente;
    if (!aceitou(retorno, 'ORIGINAL')) motivo = 'grade-inconclusiva';
    if (!await semPausas()) motivo = 'grade-inconclusiva';
    return motivo ? falha(motivo) : pronto;
  } catch {
    return protegido ? pendente : falha('grade-insegura');
  }
}
