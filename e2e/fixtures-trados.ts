import JSZip from 'jszip';

const NONE = '00000000-0000-0000-0000-000000000000';

/** One segment: identifier, source, target and what `<sdl:seg>` holds. */
type Seg = [id: string, source: string, target: string, attrs?: string, inner?: string];

export function sdlxliff(target: string, segments: Seg[]): string {
  const units = segments
    .map(
      ([id, source, text, attrs = '', inner = '']) =>
        `<trans-unit id="tu-${id}"><source>${source}</source><seg-source><mrk mtype="seg" mid="${id}">${source}</mrk></seg-source><target><mrk mtype="seg" mid="${id}">${text}</mrk></target><sdl:seg-defs><sdl:seg id="${id}"${attrs && ` ${attrs}`}>${inner}</sdl:seg></sdl:seg-defs></trans-unit>`
    )
    .join('');
  return `\uFEFF<?xml version="1.0" encoding="utf-8"?><xliff xmlns:sdl="http://sdl.com/FileTypes/SdlXliff/1.0" xmlns="urn:oasis:names:tc:xliff:document:1.2" version="1.2" sdl:version="1.0"><file original="a.docx" datatype="x-sdlfilterframework2" source-language="en-US" target-language="${target}"><body>${units}</body></file></xliff>`;
}

const version = (n: number, path: string) =>
  `<FileVersion Guid="v${n}" VersionNumber="${n}" FileName="${path.split('\\').pop()}" PhysicalPath="${path}" />`;

export interface PackageOptions {
  targets?: string[];
  type?: string;
  /** Content of files by path in the package; `null` leaves a listed file out. */
  files?: Record<string, string | null>;
}

/** A small `.sdlppx` built like the ones Trados Studio 2024 makes. */
export async function tradosPackage({
  targets = ['tr-TR'],
  type = 'ProjectPackage',
  files = {},
}: PackageOptions = {}): Promise<Uint8Array> {
  const names = ['Guide.docx', 'Help.docx', 'Logo.docx'];
  const zip = new JSZip();
  const projectFiles = names
    .map((name) => {
      const languages = targets
        .map((t) => {
          const path = `${t}\\${name}.sdlxliff`;
          const content =
            path in files
              ? files[path]
              : name === 'Guide.docx'
                ? sdlxliff(t, [
                    ['1', 'Open the <g id="7">cover</g>.', ''],
                    [
                      '2',
                      'Close the cover.',
                      'Kapağı kapat.',
                      'conf="ApprovedSignOff" origin="tm" origin-system="Main" percent="100" text-match="Source"',
                      '<sdl:value key="created_by">agency</sdl:value><sdl:value key="SegmentIdentityHash">abc=</sdl:value>',
                    ],
                  ])
                : name === 'Help.docx'
                  ? sdlxliff(t, [['1', 'Close the cover.', '']])
                  : sdlxliff(t, []);
          if (content !== null) zip.file(path.replace('\\', '/'), content);
          return `<LanguageFile Guid="${t}-${name}" LanguageCode="${t}"><FileVersions>${version(1, `${t}\\old-${name}.sdlxliff`)}${version(2, path)}</FileVersions></LanguageFile>`;
        })
        .join('');
      return `<ProjectFile Guid="p-${name}" Role="Translatable" Name="${name}"><LanguageFiles><LanguageFile Guid="src-${name}" LanguageCode="en-US"><FileVersions>${version(1, `en-US\\${name}`)}</FileVersions></LanguageFile>${languages}</LanguageFiles></ProjectFile>`;
    })
    .join('');
  const tasks = targets
    .map(
      (t) =>
        `<ManualTask Guid="task-${t}" PercentComplete="0" Status="Assigned" AssignedTo="cevirmen"><Files>${names
          .map((n) => `<TaskFile Guid="tf-${t}-${n}" Completed="false" LanguageFileGuid="${t}-${n}" Purpose="WorkFile"><Result Guid="${NONE}" /></TaskFile>`)
          .join('')}</Files></ManualTask>`
    )
    .join('');
  zip.file(
    'Demo.sdlproj',
    `<?xml version="1.0"?>\n<PackageProject Guid="project-1" Version="4.0.0.0" Comment="Cuma gününe" PackageGuid="package-1" PackageCreatedBy="ajans" PackageType="${type}"><LanguageDirections>${targets
      .map((t) => `<LanguageDirection TargetLanguageCode="${t}" SourceLanguageCode="en-US" />`)
      .join('')}</LanguageDirections><ProjectFiles>${projectFiles}<ProjectFile Guid="ref" Role="Reference" Name="style.pdf"><LanguageFiles><LanguageFile Guid="ref-1" LanguageCode="${targets[0]}"><FileVersions>${version(1, 'style.pdf')}</FileVersions></LanguageFile></LanguageFiles></ProjectFile></ProjectFiles><Tasks>${tasks}<ManualTask Guid="other" Status="Assigned"><Files><TaskFile Completed="false" LanguageFileGuid="${targets[0]}-Guide.docx" /></Files></ManualTask></Tasks><PackageTasks>${targets
      .map((t) => `<TaskRef TaskGuid="task-${t}" />`)
      .join('')}</PackageTasks></PackageProject>`
  );
  zip.file('Tm/Main.sdltm', 'x');
  return zip.generateAsync({ type: 'uint8array' });
}
