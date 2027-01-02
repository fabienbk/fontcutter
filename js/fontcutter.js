/* The bitmap being loaded */

var image = new Image();
var fileName = "";

/* Pixels of the current image, read by getImagePixels() when first needed */
var imagePixels = null;

/* Current settings, kept in sync with the form by initSettings() */
var settings = {
  charWidth: 32,
  charHeight: 32,
  topPadding: 0,
  leftPadding: 0,
  bottomPadding: 0,
  rightPadding: 0,
  autoWidth: false,
  letterSpacing: 1,
  lineData: [
    {'line': 1, 'glyphs' : "ABCDEFGHIJKLMNOPQRSTUVWXYZ" },
    {'line': 2, 'glyphs' : "abcdefghijklmnopqrstuvwxyz" },
    {'line': 3, 'glyphs' : "0123456789" }
  ]
};

/* Calls onChange with the input's value each time it changes to a valid number */
function bindNumberInput(id, onChange) {
  var input = document.getElementById(id);
  input.addEventListener('input', function() {
    if (input.value !== "" && input.validity.valid) {
      onChange(Number(input.value));
      canvasManager.refresh();
    }
  });
}

function initSettings() {
  var properties = ["charWidth", "charHeight", "topPadding", "bottomPadding", "leftPadding", "rightPadding", "letterSpacing"];
  properties.forEach(function(property) {
    bindNumberInput(property, function(value) { settings[property] = value; });
  });
  bindNumberInput('linenumber', setLineNumber);

  var autoWidth = document.getElementById('autoWidth');
  autoWidth.addEventListener('change', function() {
    settings.autoWidth = autoWidth.checked;
    document.getElementById('letterSpacing').disabled = !autoWidth.checked;
    canvasManager.refresh();
  });

  document.getElementById('testText').addEventListener('input', function() { canvasManager.refresh(); });

  renderLineTable();
}

function setLineNumber(lineNumber) {
  var lineData = settings.lineData;
  lineData.splice(lineNumber);
  while (lineData.length < lineNumber) {
    lineData.push({'line' : lineData.length + 1, 'glyphs' : ''});
  }
  renderLineTable();
}

/* Rebuilds the table holding one glyph input per text line */
function renderLineTable() {
  var body = document.querySelector('#lineTable tbody');
  body.textContent = "";

  settings.lineData.forEach(function(lineData) {
    var row = body.insertRow();

    var numberCell = row.insertCell();
    numberCell.width = 20;
    numberCell.textContent = lineData.line;

    var input = document.createElement('input');
    input.className = 'form-control';
    input.type = 'text';
    input.value = lineData.glyphs;
    input.addEventListener('input', function() {
      lineData.glyphs = input.value;
      canvasManager.refresh();
    });
    row.insertCell().appendChild(input);
  });
}

function CanvasManager() {
  this.canvasId = 'imageCanvas';
  this.canvasContainerId = 'canvas-container',
	this.canvas = document.getElementById(this.canvasId);
	this.ctx = this.canvas.getContext('2d');
  this.canvasContainer = document.getElementById(this.canvasContainerId);
    
	var imageLoader = document.getElementById('imageLoader');
	imageLoader.addEventListener('change', this.handleImage.bind(this), false);	
}

CanvasManager.prototype.refresh = function() {
  if (fileName != "") {    
    var lines = getGlyphLines();
    this.refreshCanvas(lines);
    generatePreview(lines);
    renderTestText(lines);
    generateFNTOutput(lines);
    generateXMLOutput(lines);
  }
}

CanvasManager.prototype.handleImage = function(e) {
  var file = e.target.files[0];
  if (!file) return;

  var me = this;
  var reader = new FileReader();
  reader.onload = function(event) {
    me.loadImage(event.target.result, file.name);
  };
  reader.readAsDataURL(file);
};

/* Loads an image from a URL, then shows it with its preview and output */
CanvasManager.prototype.loadImage = function(url, name) {
  var me = this;
  image.onload = function() {
    fileName = name;
    imagePixels = null;
    $('#canvas-container').show();
    $('#previewHint').hide();
    $('#results').show();
    me.canvas.width = image.width;
    me.canvas.height = image.height;
    me.refresh();
  };
  image.src = url;
};

CanvasManager.prototype.refreshCanvas = function(lines) {
  this.ctx.beginPath();
  this.ctx.clearRect (0, 0, image.width, image.height);
  this.ctx.drawImage(image, 0, 0);
    
  var charWidth = settings.charWidth;
  var charHeight = settings.charHeight;

  // Keep the closing lines visible when the grid ends exactly on the image edge
  var maxX = image.width - 1;
  var maxY = image.height - 1;

  for (var i = 0; i < lines.length; i++) {
    var columns = lines[i].length;
    var top = i * charHeight;
    var bottom = Math.min(top + charHeight, maxY);
    var right = Math.min(columns * charWidth, maxX);

    if (columns === 0) continue;

    this.line(0, top, right, top, "#aaa");
    this.line(0, bottom, right, bottom, "#aaa");

    for (var j = 0; j <= columns; j++) {
      var x = Math.min(j * charWidth, maxX);
      this.line(x, top, x, bottom, "#aaa");
    }

    for (var k = 0; k < columns; k++) {
      var glyph = lines[i][k];
      shadePadding(this.ctx, glyph.x, glyph.y, glyph.width);
      if (settings.autoWidth) {
        this.ctx.strokeStyle = "#5f5";
        this.ctx.strokeRect(glyph.x + 0.5, glyph.y + 0.5, glyph.width - 1, glyph.height - 1);
      }
    }
  }
};

CanvasManager.prototype.line = function(sx, sy, ex, ey, style) {
    this.ctx.beginPath();
    this.ctx.strokeStyle = style;
    this.ctx.moveTo(sx + 0.5, sy + 0.5);
    this.ctx.lineTo(ex + 0.5, ey + 0.5);
    this.ctx.stroke();
}

/*
 * Returns the glyphs of each line, leaving out those whose cell doesn't fit entirely inside the image.
 * As in BMFont, the glyph rectangles include the padding, so the offsets and advances compensate for it.
 */
function getGlyphLines() {
  var charWidth = settings.charWidth;
  var charHeight = settings.charHeight;
  var maxColumns = Math.floor(image.width / charWidth);
  var maxRows = Math.floor(image.height / charHeight);

  return settings.lineData.slice(0, maxRows).map(function(lineData, row) {
    return lineData.glyphs.slice(0, maxColumns).split('').map(function(character, column) {
      var x = column * charWidth;
      var y = row * charHeight;
      var width = charWidth;
      var spacing = 0;

      if (settings.autoWidth) {
        var bounds = findInkBounds(x, y);
        x += bounds.left;
        width = bounds.width;
        spacing = settings.letterSpacing;
      }

      return {
        character: character,
        x: x,
        y: y,
        width: width,
        height: charHeight,
        xoffset: -settings.leftPadding,
        yoffset: -settings.topPadding,
        xadvance: Math.max(0, width - settings.leftPadding - settings.rightPadding + spacing)
      };
    });
  });
}

function getLineHeight() {
  return Math.max(0, settings.charHeight - settings.topPadding - settings.bottomPadding);
}

function getImagePixels() {
  if (!imagePixels) {
    var canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    imagePixels = ctx.getImageData(0, 0, image.width, image.height).data;
  }
  return imagePixels;
}

/*
 * Finds the columns actually drawn on in the character cell whose top left corner is at cellX, cellY.
 * Transparent pixels are background. If the image's top left pixel is opaque, so is anything close to its color.
 */
function findInkBounds(cellX, cellY) {
  var pixels = getImagePixels();
  var opaque = pixels[3] === 255;
  var tolerance = 16;

  function isInk(x, y) {
    var i = (y * image.width + x) * 4;
    if (pixels[i + 3] === 0) return false;
    return !opaque ||
      Math.abs(pixels[i] - pixels[0]) > tolerance ||
      Math.abs(pixels[i + 1] - pixels[1]) > tolerance ||
      Math.abs(pixels[i + 2] - pixels[2]) > tolerance;
  }

  function hasInk(column) {
    for (var y = 0; y < settings.charHeight; y++) {
      if (isInk(cellX + column, cellY + y)) return true;
    }
    return false;
  }

  var left = 0;
  while (left < settings.charWidth && !hasInk(left)) left++;

  // Nothing drawn, such as a space: use half a cell
  if (left === settings.charWidth) return { left: 0, width: Math.ceil(settings.charWidth / 2) };

  var right = settings.charWidth - 1;
  while (!hasInk(right)) right--;

  return { left: left, width: right - left + 1 };
}

/* Tints the padding area of the glyph whose top left corner is at x, y */
function shadePadding(ctx, x, y, width) {
  var height = settings.charHeight;
  var top = Math.min(settings.topPadding, height);
  var bottom = Math.min(settings.bottomPadding, height - top);
  var left = Math.min(settings.leftPadding, width);
  var right = Math.min(settings.rightPadding, width - left);

  ctx.fillStyle = "rgba(255, 60, 60, 0.45)";
  ctx.fillRect(x, y, width, top);
  ctx.fillRect(x, y + height - bottom, width, bottom);
  ctx.fillRect(x, y + top, left, height - top - bottom);
  ctx.fillRect(x + width - right, y + top, right, height - top - bottom);
}

function generatePreview(lines) {
  var canvasArray = [];

  var table = $('#previewTable');
  table.empty();
  var content = "";
  for (var i = 0; i < lines.length; i++) {
    content += "<tr>";
    for (var j = 0; j < lines[i].length; j++) {
      var canvasId = "canvas_"+i+"_"+j;
      // A plain space would collapse the label and misalign the glyph below it
      var label = lines[i][j].character === ' ' ? '&nbsp;' : lines[i][j].character;
      content += "<td><div>"+label+"</div><canvas class='preview-canvas' id='"+canvasId+"' width='"+lines[i][j].width+"' height='"+settings.charHeight+"'></canvas></td>";
    }
    content += "</tr>";
  }

  table.append(content);

  for (var i = 0; i < lines.length; i++) {
    for (var j = 0; j < lines[i].length; j++) {
      var canvasId = "canvas_"+i+"_"+j;
      var canvas = document.getElementById(canvasId);
      var ctx = canvas.getContext('2d');
      var glyph = lines[i][j];
      //context.drawImage(image,sx,sy,swidth,sheight,x,y,width,height);
      ctx.drawImage(image,glyph.x,glyph.y,glyph.width,glyph.height,0,0,glyph.width,glyph.height);
      shadePadding(ctx, 0, 0, glyph.width);
    }
  }
}

/* Draws the test sentence the way a game engine would, using the exported offsets and advances */
function renderTestText(lines) {
  var glyphs = {};
  lines.forEach(function(line) {
    line.forEach(function(glyph) { glyphs[glyph.character] = glyph; });
  });

  // Start after the left padding, so that the first glyph isn't cut off
  var penX = settings.leftPadding;
  var width = 1;
  var placed = [];
  var missing = [];
  document.getElementById('testText').value.split('').forEach(function(character) {
    var glyph = glyphs[character];
    if (glyph) {
      var x = penX + glyph.xoffset;
      placed.push({ glyph: glyph, x: x });
      width = Math.max(width, x + glyph.width);
      penX += glyph.xadvance;
      return;
    }
    if (character === ' ') penX += Math.ceil(settings.charWidth / 2);
    var name = character === ' ' ? 'space' : character;
    if (missing.indexOf(name) === -1) missing.push(name);
  });

  var canvas = document.getElementById('testCanvas');
  canvas.width = width;
  canvas.height = settings.charHeight;
  var ctx = canvas.getContext('2d');
  placed.forEach(function(item) {
    var glyph = item.glyph;
    ctx.drawImage(image, glyph.x, glyph.y, glyph.width, glyph.height, item.x, 0, glyph.width, glyph.height);
  });

  document.getElementById('missingGlyphs').textContent = missing.length ? 'Not in this font: ' + missing.join(' ') : '';
}

function generateXMLOutput(lines) {
  var lineHeight = getLineHeight();
  var EOL = "\n";
  var TAB = "\t";
  var output = '<?xml version="1.0"?>'+EOL;

  //padding for each character (up, right, down, left).
  var padding = [settings.topPadding, settings.rightPadding, settings.bottomPadding, settings.leftPadding].join();

  var count = 0;
  for (var i = 0; i <  lines.length; i++) {
    count += lines[i].length;
  };

  output += '<font>'+EOL;
  output += TAB + '<info face="'+fileName+'" size="'+settings.charWidth+'" bold="0" italic="0" charset="" unicode="1" stretchH="100" smooth="1" aa="1" padding="'+padding+'" spacing="1,1" outline="0" />'+EOL;
  output += TAB + '<common lineHeight="'+lineHeight+'" base="'+lineHeight+'" scaleW="'+image.width+'" scaleH="'+image.height+'" pages="1" packed="0" alphaChnl="1" redChnl="0" greenChnl="0" blueChnl="0" />'+EOL;
  output += TAB + '<pages>'+EOL;
  output += TAB + TAB + '<page id="0" file="'+fileName+'" />'+EOL;
  output += TAB + '</pages>'+EOL;
  output += TAB + '<chars count="'+count+'">'+EOL;

  for(var line=0; line < lines.length; line++) {
    for (var i = 0; i < lines[line].length; i++) {
      var glyph = lines[line][i];
      output += TAB + TAB + '<char id="'+glyph.character.charCodeAt(0)+'"   x="'+glyph.x+'"    y="'+glyph.y+'"     width="'+glyph.width+'"    height="'+glyph.height+'" xoffset="'+glyph.xoffset+'"     yoffset="'+glyph.yoffset+'"     xadvance="'+glyph.xadvance+'"    page="0"  chnl="0" />'+EOL;
    }   
  }

  output += TAB + '</chars>'+EOL;
  output += '</font>';

  $('#xmlOutput').val(output);
}

function generateFNTOutput(lines) {
  var lineHeight = getLineHeight();
  var output = "";
  var EOL = "\n";

  //padding for each character (up, right, down, left).
  var padding = [settings.topPadding, settings.rightPadding, settings.bottomPadding, settings.leftPadding].join();

  var count = 0;
  for (var i = 0; i <  lines.length; i++) {
    count += lines[i].length;
  };
    

  output += "info face=\""+fileName+"\" size="+settings.charWidth+" bold=0 italic=0 charset=\"\" unicode=1 stretchH=100 smooth=1 aa=1 padding="+padding+" spacing=1,1 outline=0"+EOL;
  output += "common lineHeight="+lineHeight+" base="+lineHeight+" scaleW="+image.width+" scaleH="+image.height+" pages=1 packed=0 alphaChnl=1 redChnl=0 greenChnl=0 blueChnl=0"+EOL;
  output += "page id=0 file=\""+fileName+"\""+EOL;
  output += "chars count="+count+EOL;

  for(var line=0; line < lines.length; line++) {
    for (var i = 0; i < lines[line].length; i++) {
      var glyph = lines[line][i];
      output += "char id="+glyph.character.charCodeAt(0)+"   x="+glyph.x+"    y="+glyph.y+"     width="+glyph.width+"    height="+glyph.height+" xoffset="+glyph.xoffset+"     yoffset="+glyph.yoffset+"     xadvance="+glyph.xadvance+"    page=0  chnl=0"+EOL;
    }   
  }

  $('#fntOutput').val(output);
}


var canvasManager = new CanvasManager();
initSettings();

canvasManager.loadImage(exampleImage, 'example.png');
