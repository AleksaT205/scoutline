import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useVoice } from "./voice";

/** Lažno prepoznavanje govora: test sam šalje rezultate (kao Chrome u „continuous“ režimu). */
type R = { isFinal: boolean; 0: { transcript: string } };
let current: FakeRec | null = null;
class FakeRec {
  lang = "";
  continuous = false;
  interimResults = false;
  results: R[] = [];
  onresult: ((e: { resultIndex: number; results: R[] }) => void) | null = null;
  onerror = null;
  onend: (() => void) | null = null;
  start() {
    current = this;
  }
  stop() {
    this.onend?.();
  }
  abort() {}
  /** Nova reč u tekućoj rečenici (interim) ili kraj rečenice (final). */
  say(text: string, final: boolean) {
    const last = this.results[this.results.length - 1];
    const idx = last && !last.isFinal ? this.results.length - 1 : this.results.length;
    this.results[idx] = { isFinal: final, 0: { transcript: text } };
    this.onresult?.({ resultIndex: idx, results: [...this.results] });
  }
}

function Harness() {
  const [text, setText] = useState("");
  const v = useVoice(text, setText);
  return (
    <div>
      <output data-testid="text">{text}</output>
      <button onClick={v.toggle}>mic</button>
      <button onClick={() => setText("")}>send</button>
    </div>
  );
}

describe("voice input", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    current = null;
  });
  it("after sending, keeps listening and starts a new message instead of bringing the old one back", async () => {
    vi.stubGlobal("webkitSpeechRecognition", FakeRec);
    render(<Harness />);
    await act(async () => fireEvent.click(screen.getByText("mic")));
    const text = () => screen.getByTestId("text").textContent;
    act(() => current!.say("find leads", false));
    act(() => current!.say("find leads in Germany", true));
    expect(text()).toBe("find leads in Germany");
    // Pošalji dok se sledeća rečenica još izgovara
    act(() => current!.say("and", false));
    act(() => fireEvent.click(screen.getByText("send")));
    act(() => current!.say("and Austria", true)); // pripada poslatoj poruci — ne vraća se
    expect(text()).toBe("");
    act(() => current!.say("save the best one", true));
    expect(text()).toBe("save the best one");
  });
});
