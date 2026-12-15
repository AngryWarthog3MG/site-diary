/** The rules behind a page, for whoever wants them: out of the way until pressed (README R203). */
export function How({ children }: { children: React.ReactNode }) {
  return (
    <details className="ls__how">
      <summary>How this works</summary>
      <p>{children}</p>
    </details>
  );
}
