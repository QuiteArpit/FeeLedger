import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

function localApiPlugin() {
  return {
    name: 'local-vercel-api',
    configureServer(server) {
      const env = loadEnv('development', process.cwd(), '');
      Object.assign(process.env, env);

      server.middlewares.use(async (req, res, next) => {
        const urlPath = (req.url || '').split('?')[0];
        const routeMap = {
          '/api/maintenance': './api/maintenance.js',
          '/api/claims/submit': './api/claims/submit.js',
          '/api/claims/whitelist-status': './api/claims/whitelist-status.js',
          '/api/admin/claims': './api/admin/claims.js',
          '/api/admin/whitelist': './api/admin/whitelist.js',
          '/api/admin/receipt-bypass': './api/admin/receipt-bypass.js',
          '/api/admin/custom-fees': './api/admin/custom-fees.js',
        };
        const handlerPath = routeMap[urlPath];
        if (!handlerPath) return next();

        try {
          const chunks = [];
          let totalBytes = 0;
          for await (const chunk of req) {
            totalBytes += chunk.length;
            if (totalBytes > 1024 * 1024) {
              res.statusCode = 413;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Payload too large' }));
              return;
            }
            chunks.push(chunk);
          }
          const rawBody = Buffer.concat(chunks).toString('utf8');
          req.body = rawBody ? JSON.parse(rawBody) : {};

          const queryStr = (req.url || '').split('?')[1] || '';
          req.query = Object.fromEntries(new URLSearchParams(queryStr));

          res.status = (code) => {
            res.statusCode = code;
            return res;
          };
          res.json = (data) => {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(data));
          };

          const mod = await server.ssrLoadModule(handlerPath);
          await mod.default(req, res);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err.message || 'Local API error' }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localApiPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.js', 'api/**/*.test.js'],
  },
});
