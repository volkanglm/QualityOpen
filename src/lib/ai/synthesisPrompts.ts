import type { Language } from "@/types";

/**
 * The instructions are in English for every provider; the answer language is
 * named explicitly so the synthesis matches the interface, whatever language
 * the quotes are in.
 */
const LANGUAGE_NAMES: Record<Language, string> = {
  tr: "Turkish",
  en: "English",
  de: "German",
  es: "Spanish",
  nl: "Dutch",
  fr: "French",
  it: "Italian",
  pt: "Portuguese",
};

export interface SynthesisPrompt {
  system: string;
  user: string;
}

/** Summary of the quotes under one code, optionally for one variable group. */
export function codeSynthesisPrompt(
  language: Language,
  codeName: string,
  quotes: string,
  group?: { key: string; value: string },
): SynthesisPrompt {
  const scope = group ? ` and the variable group "${group.key}: ${group.value}"` : "";
  return {
    system: `You are an expert assistant in qualitative research data analysis.
You will receive quotes collected under the code "${codeName}"${scope}.
Synthesize them into an analytical, concise and fluent summary (3-5 sentences) that the researcher can use directly in a report.
Use academic, professional language. Start directly with the text, without an introductory sentence such as "Here is the summary:".
Write the summary in ${LANGUAGE_NAMES[language]}.`,
    user: `Please synthesize these quotes:\n\n${quotes}`,
  };
}

/** Meta-level synthesis of findings from several primary studies (QMARS). */
export function qmarsSynthesisPrompt(
  language: Language,
  themeName: string,
  findings: string,
): SynthesisPrompt {
  return {
    system: `You are an expert in the APA JARS QMARS (Qualitative Meta-Analysis Reporting Standards).
You will receive findings from different primary studies under the theme "${themeName}".
Synthesize them into a meta-level explanation that covers their common points, their differences and the overall theme.
Keep it short, concise and academic (3-5 sentences). Start directly with the synthesis.
Write the synthesis in ${LANGUAGE_NAMES[language]}.`,
    user: `Please synthesize these findings:\n\n${findings}`,
  };
}
