<script lang="ts">
  import { ipcRenderer, clipboard } from "electron";
  import { CheckBox, InputText } from "Common/Input";
  import { Text, Label, Flex, FlexItem, Line } from "Common";
  import { SecondaryButton } from "Common/Buttons";
  import { settings, modalBounds } from "../../../store";

  export let zIndex: number;

  const MIN_PORT = 1024;
  const MAX_PORT = 65535;

  let status: Types.McpStatus | null = null;
  let tools: Types.McpToolList | null = null;
  let token = "";
  let tokenShown = false;
  let copied = false;

  // The port is edited as text and only stored when it is a usable number.
  let portText = String($settings.mcp?.serverPort ?? 3845);
  $: port = Number(portText);
  $: portValid = Number.isInteger(port) && port >= MIN_PORT && port <= MAX_PORT;
  $: if (portValid && $settings.mcp.serverPort !== port) {
    $settings.mcp.serverPort = port;
  }

  function commandFor(secret: string): string {
    return (
      `claude mcp add --transport http fig-linux http://127.0.0.1:${portValid ? port : 3845}/mcp` +
      ($settings.mcp.requireAuth ? ` --header "Authorization: Bearer ${secret}"` : "")
    );
  }
  $: command = commandFor(tokenShown && token ? token : "<token>");

  async function refreshStatus() {
    status = await ipcRenderer.invoke("getMcpStatus");
  }
  async function loadToken() {
    token = await ipcRenderer.invoke("getMcpAuthToken");
  }
  async function onToggleToken() {
    if (!tokenShown && !token) {
      await loadToken();
    }
    tokenShown = !tokenShown;
  }
  async function onRegenerateToken() {
    token = await ipcRenderer.invoke("regenerateMcpAuthToken");
  }
  async function onCopyCommand() {
    if ($settings.mcp.requireAuth && !token) {
      await loadToken();
    }
    clipboard.writeText(commandFor(token));
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
  function firstSentence(text: string): string {
    const end = text.indexOf(". ");

    return end === -1 ? text : text.slice(0, end + 1);
  }

  // Not onMount: the Rollup build resolves "svelte" to its server entry, where
  // onMount does nothing, so the status and the tool list never loaded.
  refreshStatus();
  ipcRenderer.invoke("getMcpTools").then((list: Types.McpToolList) => (tools = list));

  let bodyHeight: number;
  $: if ($modalBounds) {
    bodyHeight = $modalBounds.height - 94;
  }

  const groups: { key: keyof Types.McpToolList; title: string; hint: string }[] = [
    { key: "read", title: "Read tools", hint: "always on" },
    { key: "write", title: "Write tools", hint: "need “Allow editing”" },
    { key: "ai", title: "Figma AI tools", hint: "need “Figma AI tools”, spend AI credits" },
  ];
</script>

<div style={`z-index: ${zIndex}; height: ${bodyHeight}px;`}>
  <Flex>
    <Flex der="column" width="-webkit-fill-available">
      <Label>Figma MCP server</Label>
      <CheckBox
        bind:checked={$settings.mcp.serverEnabled}
        text="Run the MCP server (127.0.0.1 only)"
      />
      <CheckBox bind:checked={$settings.mcp.enableWriteTools} text="Allow editing the open file" />
      <CheckBox bind:checked={$settings.mcp.enableAiTools} text="Figma AI tools (experimental)" />
      <CheckBox bind:checked={$settings.mcp.requireAuth} text="Require an access token" />
    </Flex>
    <Flex width="120px" />
    <Flex der="column" width="-webkit-fill-available">
      <Label>Port</Label>
      <InputText bind:value={portText} isValidValue={portValid} />
      {#if !portValid}
        <Text padding="8px 0 0 0">Use a port from {MIN_PORT} to {MAX_PORT}.</Text>
      {/if}
      <Flex height="20px" />
      <Label>Status</Label>
      <Flex alignItems="center">
        <Text>
          {#if status === null}
            …
          {:else if status.listening}
            Running on port {status.port}
          {:else}
            Stopped
          {/if}
        </Text>
        <Flex width="20px" />
        <SecondaryButton on:buttonClick={refreshStatus}>Refresh</SecondaryButton>
      </Flex>
      <Text padding="8px 0 0 0">Changes apply when you close Settings.</Text>
    </Flex>
  </Flex>

  {#if $settings.mcp.requireAuth}
    <Flex height="30px" />
    <Flex der="column">
      <Label>Access token</Label>
      <Flex>
        <FlexItem grow={1}>
          <InputText value={tokenShown ? token : "•".repeat(24)} />
        </FlexItem>
        <Flex width="20px" />
        <SecondaryButton on:buttonClick={onToggleToken}>
          {tokenShown ? "Hide" : "Show"}
        </SecondaryButton>
        <Flex width="10px" />
        <SecondaryButton on:buttonClick={onRegenerateToken}>Regenerate</SecondaryButton>
      </Flex>
      <Text padding="8px 0 0 0">
        Regenerating cuts off every client that still uses the old token.
      </Text>
    </Flex>
  {/if}

  <Flex height="30px" />
  <Flex der="column">
    <Label>Connect Claude Code</Label>
    <pre>{command}</pre>
    <Flex height="10px" />
    <Flex>
      <FlexItem grow={1} />
      <SecondaryButton on:buttonClick={onCopyCommand}>
        {copied ? "Copied" : "Copy command"}
      </SecondaryButton>
    </Flex>
  </Flex>

  <Flex height="40px" />
  <Line />
  <Flex height="40px" />

  <Flex der="column">
    <Label>Available tools</Label>
    {#if tools === null}
      <Text>…</Text>
    {:else}
      {#each groups as group (group.key)}
        <Text padding="12px 0 6px 0">
          <b>{group.title}</b> · {tools[group.key].length} · {group.hint}
        </Text>
        {#each tools[group.key] as tool (tool.name)}
          <p><code>{tool.name}</code> {firstSentence(tool.description)}</p>
        {/each}
      {/each}
    {/if}
  </Flex>
</div>

<style>
  div {
    position: absolute;
    background-color: var(--bg-panel);
    width: -webkit-fill-available;
    padding: 32px 32px 8px 32px;
    user-select: none;
    overflow-y: auto;
    overflow-x: hidden;
  }
  pre {
    margin: 0;
    padding: 10px;
    border: 1px solid var(--borders);
    border-radius: 3px;
    color: var(--text);
    white-space: pre-wrap;
    word-break: break-all;
    user-select: text;
  }
  p {
    margin: 4px 0;
    color: var(--text);
    font-size: 12px;
  }
  code {
    color: var(--text-active);
    user-select: text;
  }
</style>
