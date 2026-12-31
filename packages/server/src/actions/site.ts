import { Context } from 'effect'

/** Where people open this server, such as https://whiteboard.example.com. */
export class Site extends Context.Service<Site, { readonly origin: string }>()('whiteboard/Site') {}
