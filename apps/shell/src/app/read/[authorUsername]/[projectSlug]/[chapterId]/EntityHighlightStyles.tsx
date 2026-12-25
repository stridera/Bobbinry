/**
 * Styles for entity highlights applied post-render. Scoped to the reader page
 * so editor and other prose areas are untouched.
 * The default colour is plum-500, mid enough to show on the light, dark and
 * sepia reader themes alike.
 */
export function EntityHighlightStyles() {
  return (
    <style>{`
      .entity-highlight {
        cursor: pointer;
        transition: background-color 120ms ease, border-color 120ms ease;
      }
      .entity-highlight--highlight {
        background-color: rgba(152, 110, 165, 0.18);
        border-radius: 2px;
        padding: 0 2px;
      }
      .entity-highlight--highlight:hover,
      .entity-highlight--highlight:focus {
        background-color: rgba(152, 110, 165, 0.32);
        outline: none;
      }
      .entity-highlight--underline {
        border-bottom: 1px dotted rgba(152, 110, 165, 0.8);
      }
      .entity-highlight--underline:hover,
      .entity-highlight--underline:focus {
        border-bottom-color: rgba(152, 110, 165, 1);
        background-color: rgba(152, 110, 165, 0.1);
        outline: none;
      }
    `}</style>
  )
}
