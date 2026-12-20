// The GUI's connection to the server plugin: RPC calls and events (contract: interfaces/rpc/contract.js).
// The desktop app loads this folder on its own, so the RPC id is repeated here; test/gui.test.js compares them.

export const RPC_ID = "opencode-scheduler"
// The scheduler runs in the app's own background service, whichever server the window shows.
export const SERVER = "local"

/** @param {ServerService} Server */
export function createApi(Server) {
  return {
    /** Call a method. The server returns failures as { error }, so the message survives the RPC layer. @param {string} method @param {any} [input] @param {number} [timeout] seconds */
    async call(method, input = {}, timeout) {
      const response = await Server.RpcAsync(RPC_ID, method, input, timeout ? { server: SERVER, timeout } : { server: SERVER })
      if (!response.ok) throw new Error(response.error || `HTTP ${response.status}`)
      const json = response.json
      const output = json && typeof json === "object" && "output" in json ? json.output : json
      if (output && typeof output === "object" && typeof output.error === "string") throw new Error(output.error)
      return output
    },
    /** @param {string} name @param {(data: any) => void} handler */
    on(name, handler) {
      Server.OnEvent(`rpc.${RPC_ID}.${name}`, { server: SERVER }).Connect((event) => {
        const payload = event.data
        handler(payload && typeof payload === "object" && payload.data && typeof payload.data === "object" ? payload.data : payload)
      })
    },
  }
}
