// An agent and an account need somebody outside the page, so nobody answers here yet, and the page shows neither. `None` is an answer
// everything can rely on: there's no other way in, and nothing is ever sent.
import { Context, Layer, Option } from "effect"

export interface AgentShape { readonly ask: (words: string) => void }
export class Agent extends Context.Service<Agent, Option.Option<AgentShape>>()("scar/Agent") {}
export interface AccountShape { readonly name: string }
export class Account extends Context.Service<Account, Option.Option<AccountShape>>()("scar/Account") {}
export const Nobody = Layer.merge(Layer.succeed(Agent, Option.none()), Layer.succeed(Account, Option.none()))
