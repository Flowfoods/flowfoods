/** A chave opaca identifica pessoa, perfil e vitrine. Guardar só os instantes, nunca o HTML nem a identidade. */
export type ConsultaDaPrevia = { aberta: string; captura: string };
const limite = 20;

function chave(id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Prévia indisponível.');
  return 'ff:previa-diaria:historico:' + id;
}

const instante = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v))
  && new Date(v).toISOString() === v;

export function lerConsultas(armazenamento: Pick<Storage, 'getItem'>, id: string): ConsultaDaPrevia[] {
  const salvo = armazenamento.getItem(chave(id));
  if (!salvo) return [];
  const itens: unknown = JSON.parse(salvo);
  if (!Array.isArray(itens) || itens.length > limite || !itens.every(r => r && instante(r.aberta) && instante(r.captura))) {
    throw new Error('Histórico inválido.');
  }
  return itens.map(({ aberta, captura }) => ({ aberta, captura }));
}

export function registrarConsulta(armazenamento: Pick<Storage, 'getItem' | 'setItem'>, id: string, captura: string, agora = new Date()) {
  const anteriores = lerConsultas(armazenamento, id);
  if (!instante(captura)) throw new Error('Confira a data da captura.');
  const atual = { aberta: agora.toISOString(), captura };
  const registros = [atual, ...anteriores].slice(0, limite);
  armazenamento.setItem(chave(id), JSON.stringify(registros));
  return registros;
}
