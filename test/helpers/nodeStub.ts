// Stands in for Node modules, so that browser tests can import extension host code.
export const randomBytes = () => ({ toString: () => 'nonce' });
export const parse = () => ({ name: '' });
export default {};
export const realpath = async (value: string) => value;
