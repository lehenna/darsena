// The server only uses createHash to sign in with GitHub, which the demo does not do.
export const createHash = () => {
  const hash = { update: () => hash, digest: () => 'demo' };
  return hash;
};
