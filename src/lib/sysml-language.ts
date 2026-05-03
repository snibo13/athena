import type { Monaco } from "@monaco-editor/react";
import type { languages as Languages, editor as EditorNS, IPosition } from "monaco-editor";

const KEYWORDS = [
  "package", "part", "def", "item", "port", "action", "state", "flow",
  "connection", "constraint", "requirement", "interface", "allocation", "enum",
  "metadata", "occurrence", "message", "event", "attribute", "ref", "value",
  "calc", "perform", "exhibit", "assert", "satisfy", "verify", "expose",
  "import", "filter", "public", "private", "protected", "abstract", "readonly",
  "derived", "variation", "variant", "individual", "redefines", "subsets",
  "unions", "bind", "succession", "transition", "in", "out", "inout", "return",
  "if", "else", "loop", "until", "while", "decide", "merge", "join", "fork",
  "and", "or", "not", "xor", "implies", "istype", "hastype", "doc", "comment",
  "about", "language", "snapshot", "timeslice",
  "connect", "to", "end",
  "perform", "refine", "impose", "allocate",
  "verification", "analysis", "validation",
  "send", "accept", "fork", "join", "decide", "merge",
  "viewpoint", "view", "expose",
];

const BUILTIN_TYPES = [
  "String", "Integer", "Real", "Boolean", "Date", "DateTime", "Duration",
  "NumericalValue", "MeasurementReference", "ScalarValues",
];

export function registerSysMLLanguage(monaco: Monaco) {
  if (monaco.languages.getLanguages().some((l: Languages.ILanguageExtensionPoint) => l.id === "sysml")) return;

  monaco.languages.register({
    id: "sysml",
    extensions: [".sysml", ".sysl"],
    aliases: ["SysML v2", "sysml"],
  });

  monaco.languages.setMonarchTokensProvider("sysml", {
    keywords: KEYWORDS,
    builtinTypes: BUILTIN_TYPES,
    tokenizer: {
      root: [
        [/\/\/.*$/, "comment"],
        [/\/\*/, "comment", "@blockComment"],
        [/"/, "string", "@string"],
        [/\b(true|false|null)\b/, "regexp"],
        [/\b\d+(\.\d+)?\b/, "number"],
        [/::>|==>|:>>|:>|~>|@@/, "type.identifier"],
        [/[=><!~?&|+\-*/^%]+/, "operator"],
        [/[{}()[\]]/, "delimiter.bracket"],
        [/[;,.]/, "delimiter"],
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
        [/[ \t\r\n]+/, "white"],
      ],
      blockComment: [
        [/[^/*]+/, "comment"],
        [/\*\//, "comment", "@pop"],
        [/[/*]/, "comment"],
      ],
      string: [
        [/[^\\"]+/, "string"],
        [/\\./, "string.escape.invalid"],
        [/"/, "string", "@pop"],
      ],
    },
  });

  monaco.languages.setLanguageConfiguration("sysml", {
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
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
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: '"', close: '"' },
    ],
    indentationRules: {
      increaseIndentPattern: /^.*\{[^}]*$/,
      decreaseIndentPattern: /^\s*\}/,
    },
    wordPattern: /[a-zA-Z_$][\w$]*/,
  });

  monaco.languages.registerCompletionItemProvider("sysml", {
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
          label: "package",
          kind: CIK.Snippet,
          insertText: "package ${1:Name} {\n\t$0\n}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Package definition",
          range,
        },
        {
          label: "part def",
          kind: CIK.Snippet,
          insertText:
            "part def ${1:Name} {\n\tattribute ${2:name} : ${3:Real};\n\t$0\n}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Part definition",
          range,
        },
        {
          label: "port def",
          kind: CIK.Snippet,
          insertText:
            "port def ${1:Name} {\n\t${2:in} attribute ${3:name} : ${4:Real};\n\t$0\n}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Port definition",
          range,
        },
        {
          label: "requirement def",
          kind: CIK.Snippet,
          insertText:
            "requirement def ${1:Name} {\n\tdoc /* ${2:Description} */\n\t$0\n}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Requirement definition",
          range,
        },
        {
          label: "action def",
          kind: CIK.Snippet,
          insertText:
            "action def ${1:Name} {\n\tin attribute ${2:input} : ${3:Real};\n\tout attribute ${4:output} : ${5:Real};\n\t$0\n}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Action definition",
          range,
        },
        {
          label: "state def",
          kind: CIK.Snippet,
          insertText:
            "state def ${1:Name} {\n\tentry action ${2:onEntry};\n\ttransition ${3:T1} first ${4:initial}\n\t\tthen ${5:nextState};\n\t$0\n}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "State machine definition",
          range,
        },
        {
          label: "connection def",
          kind: CIK.Snippet,
          insertText:
            "connection def ${1:Name} {\n\tend ${2:source} : ${3:PortType};\n\tend ${4:target} : ~${3:PortType};\n\t$0\n}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Connection definition",
          range,
        },
        {
          label: "allocation def",
          kind: CIK.Snippet,
          insertText:
            "allocation def ${1:Name} {\n\talloc ${2:source} to ${3:target};\n\t$0\n}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Allocation definition",
          range,
        },
        {
          label: "interface def",
          kind: CIK.Snippet,
          insertText:
            "interface def ${1:Name} {\n\tend ${2:providerPort} : ${3:PortType};\n\tend ${4:requesterPort} : ~${3:PortType};\n\t$0\n}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Interface definition (connection between ports)",
          range,
        },
        {
          label: "connect",
          kind: CIK.Snippet,
          insertText: "connect ${1:part1}.${2:port1} to ${3:part2}.${4:port2};",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Bind port of one part to port of another",
          range,
        },
        {
          label: "hardware stack",
          kind: CIK.Snippet,
          insertText:
            "part def ${1:ComponentName} {\n\tattribute ${2:power} : Real;\n\tport ${3:powerIn} : ~${4:PowerPort};\n\tport ${5:signalIn} : ~${6:ControlPort};\n\t$0\n}",
          insertTextRules: CIR.InsertAsSnippet,
          detail: "Hardware component with power + control ports",
          range,
        },
      ];

      const keywordItems = KEYWORDS.map((kw) => ({
        label: kw,
        kind: CIK.Keyword,
        insertText: kw,
        range,
      }));

      const typeItems = BUILTIN_TYPES.map((t) => ({
        label: t,
        kind: CIK.Class,
        insertText: t,
        detail: "Built-in SysML v2 type",
        range,
      }));

      return { suggestions: [...snippets, ...keywordItems, ...typeItems] };
    },
  });
}
