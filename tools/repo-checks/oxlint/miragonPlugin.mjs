// Oxlint has no `no-restricted-syntax`, so the rule is a JS plugin.
const INLINE_TEXT =
    "Text passed to translate() inline. Add it to the feature's texts constant, which its harvest record reads.";

function calledName({ callee }) {
    if (callee.type === "Identifier") {
        return callee.name;
    }
    return callee.type === "MemberExpression" ? callee.property.name : undefined;
}

export default {
    meta: { name: "miragon" },
    rules: {
        "no-inline-translate-text": {
            create(context) {
                return {
                    CallExpression(node) {
                        const [text] = node.arguments;
                        if (
                            calledName(node) === "translate" &&
                            (text?.type === "Literal" || text?.type === "TemplateLiteral")
                        ) {
                            context.report({ node, message: INLINE_TEXT });
                        }
                    },
                };
            },
        },
    },
};
