export type CalloutKind = 'go-corner' | 'architecture' | 'temporary' | 'pitfall';

export type ContentBlock =
  | {
      type: 'prose';
      text: string;
    }
  | {
      type: 'list';
      ordered?: boolean;
      items: { title?: string; body: string }[];
    }
  | {
      type: 'code';
      language: 'go' | 'bash' | 'json' | 'text' | 'diff';
      filename?: string;
      caption?: string;
      code: string;
    }
  | {
      type: 'callout';
      kind: CalloutKind;
      title: string;
      body: string[];
    }
  | {
      type: 'table';
      caption?: string;
      headers: string[];
      rows: string[][];
    };

export interface Exercise {
  id: string;
  number: string;
  title: string;
  goal: string;
  artifact: string;
  requirements: string[];
  edgeCases: string[];
  verifyCommand: string;
  hints: string[];
}

export interface Section {
  id: string;
  title: string;
  blocks: ContentBlock[];
}

export interface CoursePart {
  id: string;
  number: number;
  title: string;
  subtitle: string;
  readTimeMinutes: number;
  artifactBuilt: string;
  refactorFate: string;
  goConcepts: string[];
  agentConcepts: string[];
  sections: Section[];
  exercises: Exercise[];
}
