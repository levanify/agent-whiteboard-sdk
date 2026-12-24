import { keepPageFiles, type PageFiles, type WorkerScope } from './page-files.ts'

const worker = globalThis as unknown as WorkerScope & { readonly pageFiles: PageFiles }
keepPageFiles(worker, worker.pageFiles)
