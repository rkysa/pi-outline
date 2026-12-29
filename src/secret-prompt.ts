import type { Theme } from "@earendil-works/pi-coding-agent";
import { Input, truncateToWidth, type Component } from "@earendil-works/pi-tui";

export interface SecretPromptOptions {
  title: string;
  theme: Theme;
  done(value: string | undefined): void;
  requestRender(): void;
}

export class SecretPrompt implements Component {
  readonly #options: SecretPromptOptions;
  readonly #input = new Input();

  constructor(options: SecretPromptOptions) {
    this.#options = options;
    this.#input.onSubmit = value => options.done(value);
    this.#input.onEscape = () => options.done(undefined);
  }

  handleInput(data: string): void {
    this.#input.handleInput(data);
    this.#options.requestRender();
  }

  render(width: number): string[] {
    const { theme, title } = this.#options;
    const border = theme.fg("border", "─".repeat(width));
    const hidden = "•".repeat(this.#input.getValue().length);
    const lines = [theme.fg("accent", theme.bold(title)), `> ${hidden}`, theme.fg("dim", "enter save · esc cancel · the key stays hidden")];
    return [border, ...lines.map(line => truncateToWidth(line, width)), border];
  }

  invalidate(): void {}
}
