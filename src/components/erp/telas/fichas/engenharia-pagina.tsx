import { cmvDaLista } from '@/lib/erp/canais';
import { porcentagemDoCmv } from '@/lib/erp/cmv-produto-campos';
import { custosEmCascata } from '@/lib/erp/ficha-custos';
import { ultimosTrintaDiasFechados } from '@/lib/erp/ficha-vendas';
import type { ClienteDoParceiro } from '@/lib/erp/tenant';
import type { Visao } from '@/lib/erp/visao';
import { formatarDinheiro, formatarFracao } from '@/lib/erp/unidades';
import { CadastroEngenharia } from './engenharia-cadastro';

export type ConsultaEngenharia = Record<string, string | string[] | undefined>;

// Somente o cadastro geral de pratos do parceiro. Não consulta capturas,
// transações ou provedores, nem atribui a um canal vendas de outra fonte.
export async function PaginaEngenharia({ cliente, base, empresa, recorte, consulta }: {
  cliente: ClienteDoParceiro; base: string; empresa: string; recorte: Visao; consulta: ConsultaEngenharia;
}) {
  const { fichas, parcial } = await cliente.transacao(async tx => {
    const pratos = await tx.fichaTecnica.findMany({
      where: { tipo: 'PRATO', ativa: true },
      orderBy: [{ nome: 'asc' }, { id: 'asc' }], take: 5001,
      select: {
        id: true, nome: true, fotoArquivo: true,
        secao: { select: { id: true, nome: true } }, subsecao: { select: { id: true, nome: true } },
      },
    });
    const lote = pratos.slice(0, 5000);
    // O custo por canal é indexado por ficha. Dois produtos gerais, mesmo
    // com um deles inativo, não identificam qual preço e embalagem aplicar.
    const produtos = await tx.produtoVenda.findMany({
      where: { marcaId: null, fichaId: { in: lote.map(p => p.id) } }, select: { fichaId: true },
    });
    const vistos = new Set<string>();
    const ambiguos = new Set<string>();
    for (const { fichaId } of produtos) {
      if (vistos.has(fichaId)) ambiguos.add(fichaId);
      vistos.add(fichaId);
    }
    const ids = lote.map(p => p.id).filter(id => !ambiguos.has(id));
    const custos = await custosEmCascata(tx, ids);
    const contas = await cmvDaLista(tx, ids.map(id => ({ id, tipo: 'PRATO', custo: custos.custo(id)! })));
    const fichas = lote.map(p => {
      const ambiguo = ambiguos.has(p.id);
      const conta = ambiguo ? undefined : contas.get(p.id)?.find(c => c.canal === 'IFOOD' && c.ofertado);
      return {
        id: p.id, nome: p.nome, foto: p.fotoArquivo?.slice(0, 12) ?? null,
        setor: p.secao, subsetor: p.subsecao, ambiguo,
        preco: conta?.precoCentavos == null ? null : formatarDinheiro(conta.precoCentavos),
        custo: conta?.fisico.completo && conta.fisico.valor.num > 0n ? formatarFracao(conta.fisico.valor) : null,
        cmv: conta?.cmvBp ? porcentagemDoCmv(conta.cmvBp) : null, faixa: conta?.farol.faixa ?? 'semDados' as const,
      };
    });
    return { fichas, parcial: lote.length < pratos.length };
  }, { repetivel: true });
  const chave = recorte.tipo === 'loja' ? recorte.lojaId : recorte.tipo;
  return <CadastroEngenharia key={cliente.parceiroId + ':' + chave} base={base} empresa={empresa} recorte={recorte}
    fichas={fichas} parcial={parcial} periodo={ultimosTrintaDiasFechados()} margem={consulta.analise === 'margem'} />;
}
