declare module "archiver" {
  import type { Readable, Writable } from "node:stream";

  export interface ZipArchiveOptions {
    zlib?: { level?: number };
  }

  export class ZipArchive {
    constructor(options?: ZipArchiveOptions);
    pipe<T extends Writable>(destination: T): T;
    append(source: Readable | Buffer | string, data: { name: string }): this;
    finalize(): Promise<void>;
    abort(): this;
  }
}
