import ts from 'typescript-eslint'
import vue from 'eslint-plugin-vue'
import parser from 'vue-eslint-parser'
export default [
 {files:['apps/*/src/**/*.{ts,vue}'],languageOptions:{parser:ts.parser},plugins:{'@typescript-eslint':ts.plugin},rules:{'no-duplicate-imports':'error','no-debugger':'error','no-unsafe-finally':'error','no-unreachable':'error','no-constant-binary-expression':'error','no-dupe-else-if':'error','no-dupe-keys':'error','no-fallthrough':'error','no-async-promise-executor':'error','@typescript-eslint/no-unused-vars':['error',{argsIgnorePattern:'^_'}]}},
 {files:['apps/frontend/src/**/*.vue'],plugins:{vue},languageOptions:{parser,parserOptions:{parser:ts.parser}},rules:{'vue/valid-v-model':'error','vue/no-mutating-props':'error','vue/require-v-for-key':'error','vue/no-side-effects-in-computed-properties':'error','vue/valid-v-if':'error'}}]
