const HtmlTagsToReplace = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

export function escapeHtmlTag(string) {
  return string.replace(/[&<>]/g, (tag) => HtmlTagsToReplace[tag] || tag);
}

function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function searchAll(target, search) {
  const regex = new RegExp(escapeRegExp(search), 'gi');
  const indices = [];
  let result;
  while ((result = regex.exec(target))) {
    indices.push(result.index);
  }
  return indices;
}

export function cutSentence(word, offset, sentence, sentenceNum) {
  if (sentenceNum > 0) {
    let arr = sentence.match(/((?![.!?;:。！？][''""]?\s).|\n)*[.!?;:。！？][''""]?(\s|.*$)/g);
    if (arr && arr.length > 1) {
      arr = arr
        .reduceRight((accumulation, current) => {
          if (current.search(/\.\w{0,3}\.\s$/g) !== -1) {
            accumulation[0] = current + accumulation[0];
          } else {
            accumulation.unshift(current);
          }
          return accumulation;
        }, [''])
        .filter((x) => x.length);
    } else {
      arr = [sentence];
    }

    let index = arr.findIndex((ele) => {
      if (ele.indexOf(word) !== -1 && searchAll(ele, word).indexOf(offset) !== -1) return true;
      offset -= ele.length;
      return false;
    });

    if (index === -1) index = arr.findIndex((ele) => ele.toLowerCase().includes(word.toLowerCase()));

    const left = Math.ceil((sentenceNum - 1) / 2);
    let start = index - left;
    let end = index + (sentenceNum - 1 - left);

    if (start < 0) {
      start = 0;
      end = sentenceNum - 1;
    } else if (end > arr.length - 1) {
      end = arr.length - 1;
      start = end - (sentenceNum - 1) < 0 ? 0 : end - (sentenceNum - 1);
    }

    return arr
      .slice(start, end + 1)
      .join('')
      .replaceAll(word, word.replace(/[^\s]+/g, '<b>$&</b>'));
  }
  return sentence.replaceAll(word, word.replace(/[^\s]+/g, '<b>$&</b>'));
}

export function formatSentenceWithSource(sentenceHtml, { title, chapter }) {
  const parts = [title, chapter].filter(Boolean);
  if (!parts.length) return sentenceHtml;
  return `${sentenceHtml}<br><small>${parts.join(' · ')}</small>`;
}
