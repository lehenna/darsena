// "docker" de mentira para desarrollo: no construye nada, solo lo anota en el registro falso.
const args = process.argv.slice(2);
if (args[1] === 'build') {
  const tag = args[args.indexOf('--tag') + 1]!.split(':').at(-1)!;
  for (const step of ['#1 [build 1/4] FROM node:26-alpine', '#2 [build 2/4] COPY . .', '#3 [build 3/4] RUN pnpm install', '#4 [build 4/4] RUN pnpm build']) {
    console.log(step);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  await fetch(`${process.env.REGISTRY_URL}/_built?tag=${encodeURIComponent(tag)}`);
  console.log('#2 publicado');
}

export {};
