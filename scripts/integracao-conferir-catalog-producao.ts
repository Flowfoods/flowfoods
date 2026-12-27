import { executarComandoCatalogProducao } from '@/lib/integracoes/ifood/comando-catalog-producao';
import { transporteFetch } from '@/lib/integracoes/ifood/transporte';

async function principal() {
  const controle = new AbortController();
  const parar = () => controle.abort();
  process.once('SIGINT', parar);
  process.once('SIGTERM', parar);
  try {
    const { codigo, recibo } = await executarComandoCatalogProducao(process.argv.slice(2), {
      env: process.env, transporte: transporteFetch, signal: controle.signal,
    });
    if ('motivo' in recibo && recibo.motivo === 'parametros-invalidos') {
      console.error('Use --parceiro <id interno> --autorizacao <id da autorização>.');
    } else {
      console.log(JSON.stringify(recibo));
    }
    process.exitCode = codigo;
  } catch {
    console.error('A conferência de Catalog foi interrompida.');
    process.exitCode = 1;
  } finally {
    process.off('SIGINT', parar);
    process.off('SIGTERM', parar);
  }
}

void principal();
