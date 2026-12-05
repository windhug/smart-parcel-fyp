declare module "multer" {
  import type { RequestHandler } from "express";

  namespace multer {
    interface File {
      fieldname: string;
      originalname: string;
      encoding: string;
      mimetype: string;
      size: number;
      destination?: string;
      filename?: string;
      path?: string;
      buffer: Buffer;
    }

    interface StorageEngine {}

    interface Options {
      dest?: string;
      storage?: StorageEngine;
      limits?: {
        fieldNameSize?: number;
        fieldSize?: number;
        fields?: number;
        fileSize?: number;
        files?: number;
        parts?: number;
        headerPairs?: number;
      };
    }

    interface Instance {
      single(fieldname?: string): RequestHandler;
      array(fieldname?: string, maxCount?: number): RequestHandler;
      fields(fields: ReadonlyArray<{ name: string; maxCount?: number }>): RequestHandler;
      any(): RequestHandler;
      none(): RequestHandler;
    }

    function memoryStorage(): StorageEngine;
    function diskStorage(options?: unknown): StorageEngine;
  }

  function multer(options?: multer.Options): multer.Instance;

  export = multer;
}
