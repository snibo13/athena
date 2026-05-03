import type { Monaco } from "@monaco-editor/react";
import type { languages as Languages, editor as EditorNS, IPosition } from "monaco-editor";

const KEYWORDS = [
  "part", "interface", "action", "requirement", "system",
  "provides", "requires", "performs", "satisfies", "allocates",
  "doc", "to", "as", "in", "out", "inout",
];

const DIRECTIVES = [
  "provides", "requires", "performs", "satisfies", "allocates",
  "doc", "sim.file",
];

const BUILTIN_TYPES = ["Real", "Integer", "String", "Boolean"];

export function registerSMDLanguage(monaco: Monaco) {
  if (monaco.languages.getLanguages().some((l: Languages.ILanguageExtensionPoint) => l.id === "smd")) return;

  monaco.languages.register({
    id: "smd",
    extensions: [".smd"],
    aliases: ["System Markdown", "smd"],
  });

  monaco.languages.setMonarchTokensProvider("smd", {
    keywords: KEYWORDS,
    builtinTypes: BUILTIN_TYPES,
    tokenizer: {
      root: [
        // Heading: # kind Name
        [/^#\s+(part|interface|action|requirement|system)\b.*$/, "keyword.heading"],
        // Line comment
        [/\/\/.*$/, "comment"],
        // sim block continuation — arrow function
        [/=>/, "operator"],
        [/->/, "operator"],
        [/[=]/, "operator"],
        // Directives at line start
        [/^(provides|requires|performs|satisfies|allocates|doc|sim\.file)\s*:/, "keyword"],
        // Strings
        [/"/, "string", "@string"],
        // Numbers
        [/\b\d+(\.\d+)?\b/, "number"],
        // Identifiers / keywords
        [
          /[a-zA-Z_$][\w$]*/,
          {
            cases: {
              "@keywords": "keyword",
              "@builtinTypes": "type",
              "@default": "identifier",
            },
          },
        ],
        [/[{}()[\]]/, "delimiter.bracket"],
        [/[;,.:_]/, "delimiter"],
        [/[ \t\r\n]+/, "white"],
      ],
      string: [
        [/[^\\"]+/, "string"],
        [/\\./, "string.escape.invalid"],
        [/"/, "string", "@pop"],
      ],
    },
  });

  monaco.languages.setLanguageConfiguration("smd", {
    comments: { lineComment: "//" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"],
    ],
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"' },
    ],
    wordPattern: /[a-zA-Z_$][\w$]*/,
  });

  monaco.languages.registerCompletionItemProvider("smd", {
    provideCompletionItems(model: EditorNS.ITextModel, position: IPosition) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const CIK = monaco.languages.CompletionItemKind;
      const CIR = monaco.languages.CompletionItemInsertTextRule;

      const snippets: Monaco["languages"]["CompletionItem"][] = [
        {
          label: "# part",
          kind: CIK.Snippet,
          insertText: "# part ${1:Name}\n${2:attr}: ${3:Real}\n",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Part definition",
          range,
        },
        {
          label: "# interface",
          kind: CIK.Snippet,
          insertText: "# interface ${1:Name}\nin ${2:signal}: ${3:Real}\n",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Interface (port contract)",
          range,
        },
        {
          label: "# action",
          kind: CIK.Snippet,
          insertText: [
            "# action ${1:Name}",
            "in ${2:input}: ${3:Real}",
            "out ${4:output}: ${5:Real}",
            "sim: ({ ${2:input} }) => ({ ${4:output}: ${2:input} })",
            "",
          ].join("\n"),
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Action with simulation function",
          range,
        },
        {
          label: "# requirement",
          kind: CIK.Snippet,
          insertText: [
            "# requirement ${1:Name}",
            "doc: ${2:Description}",
            "subject: ${3:PartName}",
            "check: ({ ${4:attr} }) => ${4:attr} >= ${5:threshold}",
            "",
          ].join("\n"),
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Requirement with check function",
          range,
        },
        {
          label: "# system",
          kind: CIK.Snippet,
          insertText: [
            "# system ${1:Name}",
            "${2:part1}.${3:port1} -> ${4:part2}.${5:port2}",
            "",
          ].join("\n"),
          insertTextRules: CIR.InsertAsSnippet,
          detail: "System composition",
          range,
        },
        {
          label: "provides",
          kind: CIK.Snippet,
          insertText: "provides: ${1:InterfaceName}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Provide an interface port",
          range,
        },
        {
          label: "requires",
          kind: CIK.Snippet,
          insertText: "requires: ${1:InterfaceName}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Require an interface port",
          range,
        },
        {
          label: "sim.file",
          kind: CIK.Snippet,
          insertText: "sim.file: ./${1:model}.sim.rs",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Rhai simulation script next to this .smd",
          range,
        },
        {
          label: "allocates",
          kind: CIK.Snippet,
          insertText: "allocates: ${1:ActionName} to ${2:PartName}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Allocate action to part",
          range,
        },
      ];

      const directiveItems = DIRECTIVES.map(d => ({
        label: d,
        kind: CIK.Keyword,
        insertText: `${d}: `,
        range,
      }));

      const typeItems = BUILTIN_TYPES.map(t => ({
        label: t,
        kind: CIK.Class,
        insertText: t,
        detail: "Built-in type",
        range,
      }));

      return { suggestions: [...snippets, ...directiveItems, ...typeItems] };
    },
  });
}
