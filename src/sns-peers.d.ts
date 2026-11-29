declare module "@solana/web3.js" {
  export class Connection {
    constructor(endpoint: string);
  }
  export class PublicKey {
    constructor(value: string);
    toBase58(): string;
  }
}

declare module "@bonfida/spl-name-service" {
  export function resolve(
    connection: unknown,
    domain: string
  ): Promise<{ toBase58(): string }>;
  export function getPrimaryDomain(
    connection: unknown,
    owner: unknown
  ): Promise<{ reverse?: string }>;
}
