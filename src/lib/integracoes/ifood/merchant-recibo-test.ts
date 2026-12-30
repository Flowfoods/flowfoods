import { z } from 'zod';

export const idRecibo = z.string().min(1).refine(valor => valor.trim() === valor);
export const uuidMerchant = z.uuid().toLowerCase().refine(v => v !== '00000000-0000-0000-0000-000000000000');
// Horários sem deslocamento e frações que Date.parse truncaria não comprovam a ordem dos eventos.
export const instante = z.iso.datetime({ offset: true }).refine(valor =>
  Number.isFinite(Date.parse(valor)) && !/\.\d{4}|-00:00$/.test(valor));

export const origemMerchantTest = z.strictObject({
  ambiente: z.literal('TEST'),
  parceiroId: idRecibo,
  appId: idRecibo,
  conexaoId: idRecibo,
  lojaId: idRecibo,
  marcaId: idRecibo.nullable(),
  marcaAtiva: z.literal(true),
  merchantId: uuidMerchant,
});

export const reciboMerchantTest = origemMerchantTest.extend({ requisicaoId: idRecibo.toLowerCase(), em: instante });

export type OrigemDaLeitura = z.infer<typeof origemMerchantTest>;
type Recibo = z.infer<typeof reciboMerchantTest>;
const campos = origemMerchantTest.keyof().options;

export function mesmaOrigemMerchantTest(a: OrigemDaLeitura, b: OrigemDaLeitura) {
  return campos.every(campo => a[campo] === b[campo]);
}

export function conferirSequenciaMerchantTest(origem: OrigemDaLeitura, registros: Recibo[]) {
  const ids = new Set<string>();
  let anterior = -Infinity;
  for (const registro of registros) {
    if (!mesmaOrigemMerchantTest(origem, registro)) return 'IDENTIDADE';
    const em = Date.parse(registro.em);
    if (ids.has(registro.requisicaoId) || em <= anterior) return 'SEQUENCIA';
    ids.add(registro.requisicaoId);
    anterior = em;
  }
  return null;
}
