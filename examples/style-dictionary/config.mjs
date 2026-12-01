// Style Dictionary 5 configuration for a Mimic Design tokens.json (DTCG 2025.10).
//
//   npm install --save-dev style-dictionary
//   npx style-dictionary build --config examples/style-dictionary/config.mjs
//
// Point `source` at the tokens.json you reviewed. Tokens with "status": "rejected" in
// $extensions["design.mimic"] are filtered out below.
export default {
  source: ['.mimic/tokens.json'],
  usesDtcg: true,
  platforms: {
    css: {
      transformGroup: 'css',
      buildPath: 'build/',
      files: [
        {
          destination: 'tokens.css',
          format: 'css/variables',
          filter: (token) => token.$extensions?.['design.mimic']?.status !== 'rejected',
        },
      ],
    },
    json: {
      transformGroup: 'js',
      buildPath: 'build/',
      files: [{ destination: 'tokens.flat.json', format: 'json/flat' }],
    },
  },
};
