export type SpecialCaseResolver<Error> = (projObj: Record<string, string | undefined>) => Error | void;
