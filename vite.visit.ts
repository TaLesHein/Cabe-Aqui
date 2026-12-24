import react from '@vitejs/plugin-react'
import { build, type Plugin } from 'vite'
import { DATA_ID, TEMPLATE } from './src/visit/file.ts'

/**
 * Publica junto do site o modelo do arquivo que a pessoa baixa: uma página com o visualizador, os estilos
 * e o Three.js dentro dela, porque um arquivo aberto do disco não consegue carregar outros.
 */
export function visitTemplate(): Plugin {
  let ready: Promise<string> | null = null
  return {
    name: 'modelo-da-visita',
    configureServer(server) {
      server.watcher.on('change', () => (ready = null))
      server.middlewares.use(`/${TEMPLATE}`, (_, response, next) => {
        ready ??= buildTemplate(server.config.root)
        ready.then((html) => {
          response.setHeader('Content-Type', 'text/html; charset=utf-8')
          response.end(html)
        }, (error) => {
          ready = null
          next(error)
        })
      })
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: TEMPLATE, source: await buildTemplate(process.cwd()) })
    },
  }
}

async function buildTemplate(root: string): Promise<string> {
  // Com o servidor de desenvolvimento ligado, o React iria na versão de depuração, bem mais pesada.
  const before = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  try {
    const result = await build({
      root,
      configFile: false,
      mode: 'production',
      logLevel: 'warn',
      publicDir: false,
      plugins: [react()],
      build: {
        write: false,
        cssCodeSplit: false,
        // As letras vão dentro do estilo, pelo mesmo motivo.
        assetsInlineLimit: 100_000,
        modulePreload: false,
        chunkSizeWarningLimit: 5000,
        rolldownOptions: { input: 'src/visit/main.tsx', output: { codeSplitting: false } },
      },
    })
    const files = [result].flat().flatMap((r) => ('output' in r ? r.output : []))
    const scripts = files.flatMap((f) => (f.type === 'chunk' ? [f.code] : []))
    const styles = files.flatMap((f) => (f.type === 'asset' && f.fileName.endsWith('.css') ? [String(f.source)] : []))
    if (scripts.length !== 1 || styles.length !== 1) throw new Error('A visita precisa sair num script e num estilo só')
    return page(scripts[0], styles[0])
  } finally {
    process.env.NODE_ENV = before
  }
}

/** A regra de segurança proíbe qualquer acesso à rede: o arquivo não tem como mandar nada para ninguém. */
const page = (script: string, style: string) => `<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:" />
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
    <title>Cabe Aqui</title>
    <style>${style}</style>
  </head>
  <body>
    <div id="root"></div>
    <noscript>Abra este arquivo num navegador, como o Chrome, para ver o apartamento em 3D.</noscript>
    <script type="application/json" id="${DATA_ID}"></script>
    <script type="module">${script.replace(/<(?=\/script|!--)/gi, '\\x3c')}</script>
  </body>
</html>
`
