import * as ts from "typescript";

import type { MemberList } from "../domain/memberList";
import { commentRanges } from "./comments";
import { lineOf } from "./functionUnits";
import { parseSource } from "./parseSource";

/** What the path from a declaration down to a type literal says about it. */
interface LiteralContext {
    readonly name?: string;
    readonly relatedNames: readonly string[];
}

const NO_CONTEXT: LiteralContext = { relatedNames: [] };

function namesIn(node: ts.Node): string[] {
    const names: string[] = [];
    const visit = (child: ts.Node): void => {
        if (ts.isIdentifier(child)) {
            names.push(child.text);
        }
        ts.forEachChild(child, visit);
    };
    visit(node);
    return names;
}

// Only parentheses and intersections keep a type literal the alias's own type.
function contextOf(child: ts.Node, parent: ts.Node, context: LiteralContext): LiteralContext {
    if (ts.isTypeAliasDeclaration(parent) && child === parent.type) {
        return { name: parent.name.text, relatedNames: [] };
    }
    if (ts.isParenthesizedTypeNode(parent)) {
        return context;
    }
    if (ts.isIntersectionTypeNode(parent)) {
        const otherParts = parent.types.filter((part) => part !== child);
        return {
            ...context,
            relatedNames: [...context.relatedNames, ...otherParts.flatMap(namesIn)],
        };
    }
    return NO_CONTEXT;
}

function withoutComments(
    text: string,
    start: number,
    end: number,
    comments: () => readonly ts.TextRange[],
): string {
    // Most members hold no comment; reading the file's comments only for the rest keeps the walk cheap.
    if (!text.slice(start, end).includes("/")) {
        return text.slice(start, end);
    }
    let code = "";
    let cursor = start;
    for (const comment of comments()) {
        if (comment.pos >= cursor && comment.end <= end) {
            code += `${text.slice(cursor, comment.pos)} `;
            cursor = comment.end;
        }
    }
    return code + text.slice(cursor, end);
}

function memberText(code: string): string {
    return code
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^readonly /, "")
        .replace(/ ?[;,]$/, "");
}

/** Syntax only: the members of every interface and type literal, in source order. */
export function readMemberLists(fileName: string, text: string): MemberList[] {
    const sourceFile = parseSource(fileName, text);
    let fileComments: ts.TextRange[] | undefined;
    const comments = (): readonly ts.TextRange[] => (fileComments ??= commentRanges(sourceFile));
    const lists: MemberList[] = [];
    const list = (
        node: ts.InterfaceDeclaration | ts.TypeLiteralNode,
        { name, relatedNames }: LiteralContext,
    ): MemberList => ({
        line: lineOf(sourceFile, node.getStart(sourceFile)),
        ...(name === undefined ? {} : { name }),
        members: [
            ...new Set(
                node.members.map((member) =>
                    memberText(
                        withoutComments(text, member.getStart(sourceFile), member.end, comments),
                    ),
                ),
            ),
        ],
        relatedNames,
    });
    const visit = (node: ts.Node, context: LiteralContext): void => {
        if (ts.isInterfaceDeclaration(node)) {
            const relatedNames = (node.heritageClauses ?? []).flatMap(namesIn);
            lists.push(list(node, { name: node.name.text, relatedNames }));
        } else if (ts.isTypeLiteralNode(node)) {
            lists.push(list(node, context));
        }
        ts.forEachChild(node, (child) => visit(child, contextOf(child, node, context)));
    };
    visit(sourceFile, NO_CONTEXT);
    return lists;
}
