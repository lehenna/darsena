// "docker" de mentira para desarrollo: no construye nada, solo lo anota en el registro falso.
const args = process.argv.slice(2);
if (args[1] === 'build') {
  const tag = args[args.indexOf('--tag') + 1]!.split(':').at(-1)!;
  console.log('#1 construyendo (simulado)');
  await new Promise((resolve) => setTimeout(resolve, 2000));
  await fetch(`${process.env.REGISTRY_URL}/_built?tag=${encodeURIComponent(tag)}`);
  console.log('#2 publicado');
}

export {};
