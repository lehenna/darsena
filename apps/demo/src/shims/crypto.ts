// El servidor solo usa createHash para iniciar sesión con GitHub, que la demo no hace.
export const createHash = () => {
  const hash = { update: () => hash, digest: () => 'demo' };
  return hash;
};
